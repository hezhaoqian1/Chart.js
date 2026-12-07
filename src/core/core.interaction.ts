import {_lookupByKey, _rlookupByKey} from '../helpers/helpers.collection.js';
import {getRelativePosition} from '../helpers/helpers.dom.js';
import {_angleBetween, getAngleFromPoint} from '../helpers/helpers.math.js';
import {_isPointInArea, isFinite} from '../helpers/index.js';
import {_expand, _lookupAxis} from '../helpers/helpers.lookup.js';
import type {LookupTable} from '../helpers/helpers.lookup.js';
import animator from './core.animator.js';
import {_fn} from './core.fast.js';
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

type InteractionElement = Element & VisualElement & {skip?: boolean, _pt?: number};

type AxisScale = ChartMeta['iScale'] & {_reversePixels?: boolean, _log?: boolean};

type InteractionController = ChartMeta['controller'] & {
  _sharedOptions?: Record<string, number>;
};

const abs = Math.abs;

type SortedMeta = ChartMeta & {_hu?: boolean, _pr?: boolean, _ax?: number, _un?: boolean};

const isSortedReady = (m: SortedMeta) =>
  m._sorted && !m._hu && !m._pr && !m._un && (!m._ax || (m._ax < 2 && !animator.has(m.controller.chart as unknown as Chart) && !(m._ax = 0)));

const hasFinalAnims = (chart: Chart, useFinalPosition?: boolean) => !!(useFinalPosition && animator.has(chart));

function getSortedScale(metaset: SortedMeta, position: Point): AxisScale | null {
  const data = metaset.data as unknown as LookupTable;
  const len = data.length;
  const iScale = metaset.iScale as AxisScale;
  const axis = iScale && iScale.axis;
  return isSortedReady(metaset) && len && axis !== 'r'
    && isFinite(position[axis]) && !iScale._log && isFinite(data[0][axis]) && isFinite(data[len - 1][axis])
    ? iScale : null;
}

type CartesianAxis = 'xy' | 'x' | 'y';
type ItemHandler = (element: Element & VisualElement, datasetIndex: number, index: number) => void;

const isCartesian = (axis: string): axis is CartesianAxis =>
  axis === 'xy' || axis === 'x' || axis === 'y';

const intersectAxis = (axis: string, intersect?: boolean) =>
  intersect && isCartesian(axis) ? 'xy' : axis;

type StyledMap = Map<{options?: Record<string, number>}, number>;

function pointRange(o: Record<string, number> | undefined): number {
  return o ? abs(o.radius || 0) + abs(o.hitRadius || 0) : 0;
}

function getSharedRange(
  metaset: ChartMeta & {_st?: StyledMap | false},
  axis: string,
  intersect?: boolean,
  useFinalPosition?: boolean
): number {
  const el = metaset.data[0] as InteractionElement | undefined;
  const shared = (metaset.controller as InteractionController)._sharedOptions;
  const st = metaset._st;
  const isPoint = () => el && shared && el._pt && st !== false
    && el.inRange === _fn[4] && el.inXRange === _fn[6] && el.inYRange === _fn[7] && el.getProps === _fn[8];
  if (!intersect || useFinalPosition || !isCartesian(axis) || !isPoint()) {
    return -1;
  }
  let max = pointRange(shared);
  if (st) {
    st.forEach((_, item) => {
      max = Math.max(max, pointRange(item.options));
    });
  }
  return max;
}

function findUnskipped(data: InteractionElement[], start: number, step: -1 | 1): number {
  for (let i = start, len = data.length; i >= 0 && i < len; i += step) {
    if (!data[i].skip) {
      return i;
    }
  }
  return start;
}

function evaluateRangeAxis(
  data: InteractionElement[],
  datasetIndex: number,
  lo: number,
  hi: number,
  handler: ItemHandler,
  position: Point,
  range: number,
  axis: string
): void {
  const {x: mx, y: my} = position;
  const isX = axis === 'x';
  const isXY = axis === 'xy';
  const target = isX ? mx : my;
  for (let j = lo; j <= hi; ++j) {
    const el = data[j];
    if (!el.skip && abs(target - (isX ? el.x : el.y)) < range && (!isXY || abs(mx - el.x) < range)) {
      handler(el, datasetIndex, j);
    }
  }
}

function evaluateRange(
  data: InteractionElement[],
  datasetIndex: number,
  lo: number,
  hi: number,
  handler: ItemHandler,
  position?: Point,
  range?: number,
  axis?: string
): void {
  if (range === 0) {
    return;
  }
  if (range > 0) {
    evaluateRangeAxis(data, datasetIndex, lo, hi, handler, position, range, axis);
    return;
  }
  for (let j = lo; j <= hi; ++j) {
    const element = data[j];
    if (!element.skip) {
      handler(element, datasetIndex, j);
    }
  }
}

function evaluateSorted1D(
  data: InteractionElement[],
  datasetIndex: number,
  iScale: AxisScale,
  position: Point,
  handler: ItemHandler
): void {
  const sAxis = iScale.axis as 'x' | 'y';
  const tbl = data as unknown as LookupTable;
  const res = (iScale._reversePixels ? _rlookupByKey : _lookupByKey)(tbl, sAxis, position[sAxis]);
  const lo = _expand(tbl, sAxis, findUnskipped(data, res.lo, -1), -1);
  const hi = _expand(tbl, sAxis, findUnskipped(data, res.hi, 1), 1);
  evaluateRange(data, datasetIndex, lo, hi, handler);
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
  const anim = hasFinalAnims(chart, useFinalPosition);
  for (const metaset of chart.getSortedVisibleDatasetMetas() as ChartMeta[]) {
    const data = metaset.data as InteractionElement[];
    let lo = 0;
    let hi = data.length - 1;
    const iScale = getSortedScale(metaset, position);
    const range = getSharedRange(metaset, axis, intersect, anim);
    if (iScale) {
      const searchAxis = iScale.axis as 'x' | 'y';
      if (!intersect && axis === searchAxis) {
        evaluateSorted1D(data, metaset.index, iScale, position, handler);
        continue;
      }
      if (range > 0 && (axis === 'xy' || axis === searchAxis)) {
        const value = position[searchAxis];
        const reverse = iScale._reversePixels;
        const delta = reverse ? -range : range;
        lo = _lookupAxis(data as unknown as LookupTable, searchAxis, reverse, value - delta);
        hi = _lookupAxis(data as unknown as LookupTable, searchAxis, reverse, value + delta, true);
      }
    }
    evaluateRange(data, metaset.index, lo, hi, handler, position, range, axis);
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

  evaluateInteractionItems(chart, intersectAxis(axis, true), position, evaluationFunc, true, useFinalPosition);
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

const isFastPoint = (el: InteractionElement | undefined) =>
  !!(el && el._pt && el.getCenterPoint === _fn[5] && el.getProps === _fn[8]);

function sortTail(items: InteractionItem[], start: number): void {
  if (items.length - start <= 1) {
    return;
  }
  if (start === 0) {
    items.sort((a, b) => a.index - b.index);
    return;
  }
  const tail = items.splice(start).sort((a, b) => a.index - b.index);
  for (let i = 0, len = tail.length; i < len; ++i) {
    items.push(tail[i]);
  }
}

function searchUnsorted(
  data: InteractionElement[],
  index: number,
  position: Point,
  axis: CartesianAxis,
  getMinDist: () => number,
  evaluate: ItemHandler
): void {
  const {x: mx, y: my} = position;
  const isX = axis === 'x';
  const isXY = axis === 'xy';
  const target = isX ? mx : my;
  let d = getMinDist();
  for (let j = 0, len = data.length; j < len; ++j) {
    const el = data[j];
    if (!el.skip && abs(target - (isX ? el.x : el.y)) <= d && (!isXY || abs(mx - el.x) <= d)) {
      evaluate(el, index, j);
      d = getMinDist();
    }
  }
}

function searchSortedAxis(
  data: InteractionElement[],
  index: number,
  iScale: AxisScale,
  position: Point,
  getMinDist: () => number,
  evaluate: ItemHandler
): void {
  const axis = iScale.axis as 'x' | 'y';
  const target = position[axis];
  const {lo} = (iScale._reversePixels ? _rlookupByKey : _lookupByKey)(data as unknown as LookupTable, axis, target);
  const len = data.length;
  const step = (idx: number) => {
    if (idx < 0 || idx >= len) {
      return false;
    }
    const el = data[idx];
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

function searchNearest(
  metaset: ChartMeta,
  axis: CartesianAxis,
  position: Point,
  getMinDist: () => number,
  evaluate: ItemHandler,
  anim?: boolean
): boolean {
  const {index} = metaset;
  const data = metaset.data as InteractionElement[];
  const iScale = getSortedScale(metaset, position);
  const sameAxis = !!(iScale && axis === iScale.axis);
  if (isFastPoint(data[0])) {
    if (iScale && (sameAxis || axis === 'xy')) {
      searchSortedAxis(data, index, iScale, position, getMinDist, evaluate);
      return true;
    }
    if (!anim) {
      searchUnsorted(data, index, position, axis, getMinDist, evaluate);
      return false;
    }
  } else if (sameAxis) {
    evaluateSorted1D(data, index, iScale, position, evaluate);
    return false;
  }
  evaluateRange(data, index, 0, data.length - 1, evaluate);
  return false;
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

  if (!isCartesian(axis) || intersect) {
    evaluateInteractionItems(chart, intersectAxis(axis, intersect), position, evaluationFunc, intersect, useFinalPosition);
    return items;
  }

  const anim = hasFinalAnims(chart, useFinalPosition);
  const getMinDist = () => minDistance;
  for (const metaset of chart.getSortedVisibleDatasetMetas() as ChartMeta[]) {
    dsStart = items.length;
    if (searchNearest(metaset, axis, position, getMinDist, evaluationFunc, anim)) {
      sortTail(items, dsStart);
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
