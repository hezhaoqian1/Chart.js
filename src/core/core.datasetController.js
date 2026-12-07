import Animations, {_animationsNeedContext} from './core.animations.js';
import {_cancelAnims} from './core.animator.js';
import defaults from './core.defaults.js';
import {_ctxCache, _fn} from './core.fast.js';
import {isArray, isFinite, isFunction, isNullOrUndef, isObject, valueOrDefault, resolveObjectKey, defined} from '../helpers/helpers.core.js';
import {_attachContext, _descriptors} from '../helpers/helpers.config.js';
import {_lookupByKey, listenArrayEvents, unlistenArrayEvents} from '../helpers/helpers.collection.js';
import {createContext, sign} from '../helpers/index.js';

/**
 * @typedef { import('./core.controller.js').default } Chart
 * @typedef { import('./core.scale.js').default } Scale
 */

function scaleClip(scale, allowedOverflow) {
  const opts = scale && scale.options || {};
  const reverse = opts.reverse;
  const min = opts.min === undefined ? allowedOverflow : 0;
  const max = opts.max === undefined ? allowedOverflow : 0;
  return {
    start: reverse ? max : min,
    end: reverse ? min : max
  };
}

function defaultClip(xScale, yScale, allowedOverflow) {
  if (allowedOverflow === false) {
    return false;
  }
  const x = scaleClip(xScale, allowedOverflow);
  const y = scaleClip(yScale, allowedOverflow);

  return {
    top: y.end,
    right: x.end,
    bottom: y.start,
    left: x.start
  };
}

function toClip(value) {
  let t, r, b, l;

  if (isObject(value)) {
    t = value.top;
    r = value.right;
    b = value.bottom;
    l = value.left;
  } else {
    t = r = b = l = value;
  }

  return {
    top: t,
    right: r,
    bottom: b,
    left: l,
    disabled: value === false
  };
}

function applyStack(metasets, values, value, dsIndex, mode) {
  if (value === null) {
    return;
  }

  const singleMode = mode === 'single';
  for (let i = 0, ilen = metasets.length; i < ilen; ++i) {
    const meta = metasets[i];
    if (!meta.visible) {
      continue;
    }
    const idx = meta.index;
    if (idx === dsIndex) {
      return value;
    }
    const otherValue = values[idx];
    if (isFinite(otherValue) && (singleMode || value === 0 || sign(value) === sign(otherValue))) {
      value += otherValue;
    }
  }

  return 0;
}

function convertObjectDataToArray(data, meta) {
  const {iScale, vScale} = meta;
  const iAxisKey = iScale.axis === 'x' ? 'x' : 'y';
  const vAxisKey = vScale.axis === 'x' ? 'x' : 'y';
  const keys = Object.keys(data);
  const adata = new Array(keys.length);
  let i, ilen, key;
  for (i = 0, ilen = keys.length; i < ilen; ++i) {
    key = keys[i];
    adata[i] = {
      [iAxisKey]: key,
      [vAxisKey]: data[key]
    };
  }
  return adata;
}

function isStacked(scale, meta) {
  const stacked = scale && scale.options.stacked;
  return stacked || (stacked === undefined && meta.stack !== undefined);
}

function getStackKey(indexScale, valueScale, meta) {
  return `${indexScale.id}.${valueScale.id}.${meta.stack || meta.type}`;
}

function getUserBounds(scale) {
  const {min, max, minDefined, maxDefined} = scale.getUserBounds();
  return {
    min: minDefined ? min : Number.NEGATIVE_INFINITY,
    max: maxDefined ? max : Number.POSITIVE_INFINITY
  };
}

function updateTopBottom(stack, metas) {
  let top = null;
  let bottom = null;
  for (let j = metas.length - 1; j >= 0 && (top === null || bottom === null); --j) {
    const idx = metas[j].index;
    const value = stack[idx];
    if (top === null && value > 0) {
      top = idx;
    }
    if (bottom === null && value < 0) {
      bottom = idx;
    }
  }
  stack._top = top;
  stack._bottom = bottom;
}

const UNSET = {};

function getSubStack(chart, meta) {
  const stacks = chart._stacks || (chart._stacks = {}); // map structure is {stackKey: {datasetIndex: value}}
  const key = getStackKey(meta.iScale, meta.vScale, meta);
  return stacks[key] || (stacks[key] = {});
}

function initStackKeys(meta, end) {
  const keys = meta._sx || (meta._sx = []);
  while (keys.length < end) {
    keys.push(UNSET);
  }
  return keys;
}

function recordStaleKey(dirty, prev, index) {
  if (prev !== UNSET && (!Number.isNaN(prev) || !Number.isNaN(index))) {
    (dirty || (dirty = [])).push(prev);
  }
  return dirty;
}

function clearStaleStacks(subStack, datasetIndex, keys, dirty, metas) {
  const live = dirty.length > 1 ? new Set(keys) : null;
  for (let i = 0, ilen = dirty.length; i < ilen; ++i) {
    const prev = dirty[i];
    if (live ? !live.has(prev) : !keys.includes(prev)) {
      clearItemStack(subStack[prev], datasetIndex, subStack, prev);
      if (subStack[prev]) {
        updateTopBottom(subStack[prev], metas);
      }
    }
  }
}

function updateStacks(controller, parsed, start, count) {
  const {chart, _cachedMeta: meta} = controller;
  const s = Math.max(0, start);
  const end = Math.min(start + count, parsed.length);
  if (s >= end) {
    return;
  }

  const {iScale, vScale, index: datasetIndex} = meta;
  const iAxis = iScale.axis;
  const vAxis = vScale.axis;
  const subStack = getSubStack(chart, meta);
  const metas = vScale.getMatchingVisibleMetas(meta.type);
  const keys = initStackKeys(meta, end);
  let dirty;

  for (let i = s; i < end; ++i) {
    const item = parsed[i];
    const {[iAxis]: index, [vAxis]: value} = item;
    const prev = keys[i];
    if (prev !== index) {
      keys[i] = index;
      dirty = recordStaleKey(dirty, prev, index);
    }
    const itemStacks = item._stacks || (item._stacks = {});
    const stack = itemStacks[vAxis] = subStack[index] || (subStack[index] = {});
    stack[datasetIndex] = value;

    updateTopBottom(stack, metas);

    const visualValues = stack._visualValues || (stack._visualValues = {});
    visualValues[datasetIndex] = value;
  }
  if (dirty) {
    clearStaleStacks(subStack, datasetIndex, keys, dirty, metas);
  }
}

function getFirstScaleId(chart, axis) {
  const scales = chart.scales;
  return Object.keys(scales).filter(key => scales[key].axis === axis).shift();
}

function createDatasetContext(parent, index) {
  return createContext(parent,
    {
      active: false,
      dataset: undefined,
      datasetIndex: index,
      index,
      mode: 'default',
      type: 'dataset'
    }
  );
}

function createDataContext(parent, index, element) {
  return createContext(parent, {
    active: false,
    dataIndex: index,
    parsed: undefined,
    raw: undefined,
    element,
    index,
    mode: 'default',
    type: 'data'
  });
}

function clearItemStack(stack, datasetIndex, subStack, index) {
  if (!stack || !(datasetIndex in stack)) {
    return;
  }
  delete stack[datasetIndex];
  const visualValues = stack._visualValues;
  if (visualValues) {
    delete visualValues[datasetIndex];
  }
  if (subStack && subStack[index] === stack && Object.keys(stack).every(k => k[0] === '_')) {
    delete subStack[index];
  }
}

function clearStacks(meta, items) {
  // Not using meta.index here, because it might be already updated if the dataset changed location
  const {controller, iScale, vScale} = meta;
  const axis = vScale && vScale.axis;
  if (!axis) {
    return;
  }

  const datasetIndex = controller.index;
  const stacks = controller.chart && controller.chart._stacks;
  const subStack = stacks && iScale && stacks[getStackKey(iScale, vScale, meta)];
  if (!items) {
    meta._sx = undefined;
    if (subStack && !controller._parsing) {
      Object.keys(subStack).forEach(k => clearItemStack(subStack[k], datasetIndex, subStack, k));
    }
  }
  (items || meta._parsed).forEach(p => {
    const s = p && p._stacks;
    clearItemStack(s && s[axis], datasetIndex, subStack, s && subStack && p[iScale.axis]);
  });
}

function isSortedItem(meta, cur, prev, iAxis) {
  const val = cur[iAxis];
  if (val === undefined) {
    meta._hu = true;
    return true;
  }
  return val !== null && !Number.isNaN(val) && !(prev && val < prev[iAxis]);
}

const isDirectUpdateMode = (mode) => mode === 'reset' || mode === 'none';
/** @return {boolean} */
export const _isDirect = (controller, mode) => isDirectUpdateMode(mode) || controller.chart._animationsDisabled;
const cloneIfNotShared = (cached, shared) => shared ? cached : Object.assign({}, cached, {$shared: false});
let origGetCtx;
const isIdx = (c, i) => i === (i | 0) && i >= 0 && i < c._cachedMeta.data.length && c.getContext === origGetCtx;

const isIdxArr = (v, k, isIndexable) => isArray(v) && isIndexable(k);
const isComplex = (v) => isObject(v) || (isArray(v) && v.length > 0 && isObject(v[0]));
const canScript = (v, val, hasHover) => !hasHover && !(/** @type {any} */ (v)._h) && v.length <= 1 && !isComplex(val);
const hasHoverPrefix = (prefixes) => prefixes.some(p => p.toLowerCase().includes('hover'));
const wrapVal = (r, resolved, ctx, k, raw, fromFn) => {
  const t = resolved || _attachContext(r, ctx);
  return /** @type {any} */ (_fn[11])(k, raw, /** @type {any} */ (t)[_ctxCache], fromFn);
};

function createOptsProxy(resolve) {
  const R = Reflect;
  const fwd = (fn) => (_t, p) => fn(resolve(), p);
  return new Proxy({}, {
    get: (_t, p) => {
      const o = resolve();
      return R.get(o, p, o);
    },
    set: (_t, p, v) => {
      const o = resolve();
      return R.set(o, p, v, o);
    },
    deleteProperty: fwd(R.deleteProperty),
    has: fwd(R.has),
    ownKeys: () => R.ownKeys(resolve()),
    getOwnPropertyDescriptor: fwd(R.getOwnPropertyDescriptor),
    getPrototypeOf: () => R.getPrototypeOf(resolve())
  });
}

function seedCache(edgeCache, dyn, out, doneIdx, curKey) {
  for (let k = 0; k < doneIdx; k += 3) {
    const key = dyn[k];
    edgeCache[key] = out[key];
  }
  if (curKey !== null) {
    edgeCache._stack = new Set([curKey]);
  }
}

function clearStack(edgeCache, key) {
  if (key !== null && edgeCache && edgeCache._stack) {
    edgeCache._stack.delete(key);
  }
}

function resolveObjVal(r, resolved, ctx, k, raw, kind) {
  if (isArray(raw)) {
    if (!raw.length) {
      return raw;
    }
    const idx = ctx.index;
    if (kind !== 1 && idx !== undefined) {
      const el = raw[idx % raw.length];
      return isObject(el) ? wrapVal(r, resolved, ctx, k, raw, kind > 0) : el;
    }
    return isObject(raw[0]) ? wrapVal(r, resolved, ctx, k, raw, kind > 0) : raw;
  }
  return isObject(raw) ? wrapVal(r, resolved, ctx, k, raw, kind > 0) : raw;
}

function finishRest(names, k, out, resolved) {
  for (let m = names.indexOf(k) + 1; m < names.length; ++m) {
    const p = names[m];
    out[p] = resolved[p];
  }
}

function createRunner(r, names, dyn) {
  let busy = false;
  let curCtx = null;
  let curOut = null;
  let doneIdx = 0;
  let curKey = null;
  let edgeResolved = null;
  let edgeCache = null;

  function resolve() {
    if (!edgeResolved) {
      edgeResolved = _attachContext(r, curCtx);
      edgeCache = /** @type {any} */ (edgeResolved)[_ctxCache];
      seedCache(edgeCache, dyn, curOut, doneIdx, curKey);
    }
    return edgeResolved;
  }

  const proxy = createOptsProxy(resolve);

  function evalEntry(ctx, out, j) {
    const k = dyn[j];
    const v = dyn[j + 1];
    const kind = dyn[j + 2];
    if (!kind) {
      out[k] = resolveObjVal(r, null, ctx, k, v, 0);
      doneIdx = j + 3;
      return false;
    }
    curKey = k;
    let val = v(ctx, proxy);
    curKey = null;
    if (edgeCache) {
      clearStack(edgeCache, k);
    }
    if (val && typeof val === 'object') {
      val = resolveObjVal(r, edgeResolved, ctx, k, val, kind);
    }
    out[k] = val;
    doneIdx = j + 3;
    if (edgeResolved) {
      edgeCache[k] = val;
      finishRest(names, k, out, edgeResolved);
      return true;
    }
    return false;
  }

  return (c, cache, planKey, base, i, active, mode) => {
    if (busy || edgeResolved) {
      if (edgeResolved) {
        cache[planKey] = false;
      }
      return;
    }
    busy = true;
    let out;
    try {
      const ctx = c.getContext(i, active, mode);
      out = {...base};
      curCtx = ctx;
      curOut = out;
      doneIdx = 0;
      for (let j = 0; j < dyn.length; j += 3) {
        if (evalEntry(ctx, out, j)) {
          break;
        }
      }
    } finally {
      if (edgeCache) {
        clearStack(edgeCache, curKey);
      }
      curKey = null;
      busy = false;
      if (edgeResolved) {
        cache[planKey] = false;
      }
    }
    return out;
  };
}

function buildPlan(r, names, values, hasHover) {
  const {isScriptable, isIndexable} = _descriptors(r);
  const base = {$shared: false};
  const dyn = [];
  let hasFn = false;
  for (const k of names) {
    const v = r[k];
    if (isScriptable(k) && isFunction(v)) {
      if (!canScript(v, values[k], hasHover)) {
        return false;
      }
      hasFn = true;
      dyn.push(k, v, isIndexable(k) ? 2 : 1);
      base[k] = undefined;
      continue;
    }
    if (isComplex(v)) {
      return false;
    }
    if (isIdxArr(v, k, isIndexable)) {
      dyn.push(k, v, 0);
      base[k] = undefined;
      continue;
    }
    base[k] = v;
  }
  if (!dyn.length) {
    return false;
  }
  return [base, dyn, hasFn ? createRunner(r, names, dyn) : null];
}

function readArr(plan, i) {
  const out = {...plan[0]};
  const dyn = plan[1];
  for (let j = 0; j < dyn.length; j += 3) {
    const a = dyn[j + 1];
    const v = a.length ? a[i % a.length] : a;
    if (isObject(v)) {
      return;
    }
    out[dyn[j]] = v;
  }
  return out;
}

function readCached(c, cache, key, i, sharing, active, mode) {
  const hit = cache[key];
  if (hit) {
    return cloneIfNotShared(hit, sharing);
  }
  const planKey = '\0$' + key;
  const plan = isIdx(c, i) && cache[planKey];
  if (!plan) {
    return;
  }
  const run = plan[2];
  return run ? run(c, cache, planKey, plan[0], i, active, mode) : readArr(plan, i);
}

function storeOpts(c, cache, key, values, sharing, config, scopes, prefixes, names, i) {
  if (values.$shared) {
    cache[key] = Object.freeze(values);
    return cloneIfNotShared(values, sharing);
  }
  const planKey = '\0$' + key;
  if (cache[planKey] === undefined) {
    const r = config.createResolver(scopes, undefined, prefixes);
    cache['\0r' + key] = r;
    if (isIdx(c, i)) {
      cache[planKey] = buildPlan(r, names, values, hasHoverPrefix(prefixes));
    }
  }
  return values;
}
const isSimpleKey = (k) => typeof k === 'string' && (/^[^.]*[^.\\]$/).test(k);
const isLinearParse = (s) => s.parse === _fn[2];
const parseVal = (s, lin, v, i) => lin && Number.isFinite(v) ? v : s.parse(v, i);

function commitParsed(meta, parsed, start, count, replace, full) {
  const _parsed = meta._parsed;
  const iAxis = meta.iScale.axis;
  let sorted = meta._sorted;
  if (full) {
    meta._hu = false;
    sorted = true;
  }
  let prev = start > 0 && _parsed[start - 1];
  if (replace) {
    meta._parsed = parsed;
  } else if (_parsed.length < start + count) {
    // Grow once, instead of on every assignment below
    _parsed.length = start + count;
  }
  for (let i = 0; i < count && (!replace || sorted); ++i) {
    const cur = parsed[i];
    if (!replace) {
      _parsed[i + start] = cur;
    }
    if (sorted) {
      sorted = isSortedItem(meta, cur, prev, iAxis);
      prev = cur;
    }
  }
  meta._sorted = sorted;
}

const updateTarget = (ctrl, target, index, props, mode) =>
  isDirectUpdateMode(mode)
    ? _cancelAnims(ctrl.chart, target, props)
    : ctrl._resolveAnimations(index, mode).update(target, props);

function getFastPoints(controller, styled, elements, start, end) {
  const opts = controller._sharedOptions;
  const type = controller.dataElementType;
  const indices = opts && styled !== false && (opts.radius < 0.1 || opts.pointStyle === false) && type && type.prototype.draw === _fn[3] ? [] : null;
  if (!styled || !styled.size) {
    return indices;
  }
  styled.forEach((idx, el) => {
    const i = !el.active && el.options === opts ? -1 : (elements[idx] === el ? idx : elements.indexOf(el));
    if (i < 0) {
      styled.delete(el);
      return;
    }
    if (i !== idx) {
      styled.set(el, i);
    }
    if (indices && i >= start && i < end) {
      indices.push(i);
    }
  });
  return indices && indices.sort((a, b) => a - b).map(i => elements[i]);
}

function getMinMaxX(_parsed, start, end) {
  let min = Infinity;
  let max = -Infinity;
  for (let i = start; i < end; ++i) {
    const raw = _parsed[i].x;
    const val = typeof raw === 'number' ? raw : (isFinite(raw) ? +raw : NaN);
    if (val < min && val > -Infinity) {
      min = val;
    }
    if (val > max && val < Infinity) {
      max = val;
    }
  }
  return {min, max};
}

function getMinMaxY(_parsed, start, end) {
  let min = Infinity;
  let max = -Infinity;
  for (let i = start; i < end; ++i) {
    const raw = _parsed[i].y;
    const val = typeof raw === 'number' ? raw : (isFinite(raw) ? +raw : NaN);
    if (val < min && val > -Infinity) {
      min = val;
    }
    if (val > max && val < Infinity) {
      max = val;
    }
  }
  return {min, max};
}

function getMinMaxBounded(_parsed, start, end, scaleAxis, otherAxis, otherMin, otherMax) {
  let min = Infinity;
  let max = -Infinity;
  for (let i = start; i < end; ++i) {
    const parsed = _parsed[i];
    const otherValue = parsed[otherAxis];
    if (otherMin > otherValue || otherMax < otherValue) {
      continue;
    }
    const raw = parsed[scaleAxis];
    if (isFinite(raw)) {
      const val = +raw;
      if (val < min) {
        min = val;
      }
      if (val > max) {
        max = val;
      }
    }
  }
  return {min, max};
}

function getMinMaxUnstacked(_parsed, start, end, scaleAxis, otherAxis, otherMin, otherMax) {
  if (otherMin === -Infinity && otherMax === Infinity) {
    if (scaleAxis === 'y') {
      return getMinMaxY(_parsed, start, end);
    }
    if (scaleAxis === 'x') {
      return getMinMaxX(_parsed, start, end);
    }
  }
  return getMinMaxBounded(_parsed, start, end, scaleAxis, otherAxis, otherMin, otherMax);
}

function initElements(controller, start, count) {
  const {chart, _cachedMeta: meta} = controller;
  if (!chart.chartArea) {
    return;
  }
  const iScale = !controller._parsing && meta.iScale;
  const labels = iScale && iScale._labels;
  const len = labels && labels.length;
  meta._ins = true;
  try {
    controller.updateElements(meta.data, start, count, 'reset');
  } finally {
    meta._ins = false;
    if (labels) {
      labels.length = len;
    } else if (iScale && iScale._labels) {
      iScale._labels = undefined;
    }
  }
}

function drawDatasetElement(meta, ctx, area, start, count) {
  const dataset = meta.dataset;
  if (dataset) {
    if (dataset.updateControlPoints) {
      dataset.updateControlPoints(area, meta.iScale && meta.iScale.axis);
    }
    dataset.draw(ctx, area, start, count);
  }
}

export default class DatasetController {

  /**
   * @type {any}
   */
  static defaults = {};

  /**
   * Element type used to generate a meta dataset (e.g. Chart.element.LineElement).
   */
  static datasetElementType = null;

  /**
   * Element type used to generate a meta data (e.g. Chart.element.PointElement).
   */
  static dataElementType = null;

  /**
	 * @param {Chart} chart
	 * @param {number} datasetIndex
	 */
  constructor(chart, datasetIndex) {
    this.chart = chart;
    this._ctx = chart.ctx;
    this.index = datasetIndex;
    this._cachedDataOpts = {};
    this._cachedMeta = this.getMeta();
    this._type = this._cachedMeta.type;
    this.options = undefined;
    /** @type {boolean | object} */
    this._parsing = false;
    this._data = undefined;
    this._objectData = undefined;
    this._sharedOptions = undefined;
    this._drawStart = undefined;
    this._drawCount = undefined;
    this.enableOptionSharing = false;
    this.supportsDecimation = false;
    this.$context = undefined;
    this._syncList = [];
    this.datasetElementType = new.target.datasetElementType;
    this.dataElementType = new.target.dataElementType;

    this.initialize();
  }

  initialize() {
    const meta = this._cachedMeta;
    this.configure();
    this.linkScales();
    meta._stacked = isStacked(meta.vScale, meta);
    this.addElements();

    if (this.options.fill && !this.chart.isPluginEnabled('filler')) {
      console.warn("Tried to use the 'fill' option without the 'Filler' plugin enabled. Please import and register the 'Filler' plugin and make sure it is not disabled in the options");
    }
  }

  updateIndex(datasetIndex) {
    if (this.index !== datasetIndex) {
      clearStacks(this._cachedMeta);
    }
    this.index = datasetIndex;
  }

  linkScales() {
    const chart = this.chart;
    const meta = this._cachedMeta;
    const dataset = this.getDataset();

    const chooseId = (axis, x, y, r) => axis === 'x' ? x : axis === 'r' ? r : y;

    const xid = meta.xAxisID = valueOrDefault(dataset.xAxisID, getFirstScaleId(chart, 'x'));
    const yid = meta.yAxisID = valueOrDefault(dataset.yAxisID, getFirstScaleId(chart, 'y'));
    const rid = meta.rAxisID = valueOrDefault(dataset.rAxisID, getFirstScaleId(chart, 'r'));
    const indexAxis = meta.indexAxis;
    const iid = meta.iAxisID = chooseId(indexAxis, xid, yid, rid);
    const vid = meta.vAxisID = chooseId(indexAxis, yid, xid, rid);
    meta.xScale = this.getScaleForId(xid);
    meta.yScale = this.getScaleForId(yid);
    meta.rScale = this.getScaleForId(rid);
    meta.iScale = this.getScaleForId(iid);
    meta.vScale = this.getScaleForId(vid);
  }

  getDataset() {
    return this.chart.data.datasets[this.index];
  }

  getMeta() {
    return this.chart.getDatasetMeta(this.index);
  }

  /**
	 * @param {string} scaleID
	 * @return {Scale}
	 */
  getScaleForId(scaleID) {
    return this.chart.scales[scaleID];
  }

  /**
	 * @private
	 */
  _getOtherScale(scale) {
    const meta = this._cachedMeta;
    return scale === meta.iScale
      ? meta.vScale
      : meta.iScale;
  }

  reset() {
    this._update('reset');
  }

  /**
	 * @private
	 */
  _destroy() {
    const {chart, _cachedMeta: meta} = this;
    if (this._data) {
      unlistenArrayEvents(this._data, this);
    }
    if (meta._stacked) {
      clearStacks(meta);
    }
    _cancelAnims(chart, [this._sharedOptions, meta, meta.dataset, meta.data]);
    this._sharedOptions = meta._st = undefined;
  }

  /**
	 * @param {boolean} [reset]
	 * @private
	 */
  _dataCheck(reset) {
    const dataset = this.getDataset();
    const data = dataset.data || (dataset.data = []);
    const _data = this._data;
    const isObj = isObject(data);

    // In order to correctly handle data addition/deletion animation (and thus simulate
    // real-time charts), we need to monitor these data modifications and synchronize
    // the internal metadata accordingly.

    if (_data === data || (isObj && !reset && this._objectData === data)) {
      return;
    }
    const meta = this._cachedMeta;
    if (_data) {
      // This case happens when the user replaced the data instance.
      unlistenArrayEvents(_data, this);
      // Discard old parsed data and stacks
      clearStacks(meta);
      meta._parsed = [];
      this._syncList = [];
    }
    this._objectData = isObj ? /** @type {any} */ (data) : undefined;
    if (isObj) {
      this._data = convertObjectDataToArray(data, meta);
    } else {
      if (Object.isExtensible(data)) {
        listenArrayEvents(data, this);
      }
      this._data = data;
    }
  }

  addElements() {
    const meta = this._cachedMeta;

    this._dataCheck();

    if (this.datasetElementType) {
      meta.dataset = new this.datasetElementType();
    }
  }

  buildOrUpdateElements(resetNewElements) {
    const meta = this._cachedMeta;
    const dataset = this.getDataset();
    let stackChanged = false;
    this._cachedDataOpts = {};

    this._dataCheck(true);

    // make sure cached _stacked status is current
    const oldStacked = meta._stacked;
    meta._stacked = isStacked(meta.vScale, meta);

    // detect change in stack option
    if (meta.stack !== dataset.stack) {
      stackChanged = true;
      // remove values from old stack
      clearStacks(meta);
      meta.stack = dataset.stack;
    }

    // Re-sync meta data in case the user replaced the data array or if we missed
    // any updates and so make sure that we handle number of datapoints changing.
    this._resyncElements(resetNewElements);

    // if stack changed, update stack values for the whole dataset
    if (stackChanged || oldStacked !== meta._stacked) {
      updateStacks(this, meta._parsed, 0, meta._parsed.length);
      meta._stacked = isStacked(meta.vScale, meta);
    }
  }

  /**
	 * Merges user-supplied and default dataset-level options
	 * @private
	 */
  configure() {
    const config = this.chart.config;
    const scopeKeys = config.datasetScopeKeys(this._type);
    const scopes = config.getOptionScopes(this.getDataset(), scopeKeys, true);
    this.options = config.createResolver(scopes, this.getContext());
    this._parsing = this.options.parsing;
    this._cachedDataOpts = {};
  }

  /**
	 * @param {number} start
	 * @param {number} count
	 */
  parse(start, count) {
    const {_cachedMeta: meta, _data: data} = this;
    const {_stacked} = meta;
    const full = start === 0 && count === data.length;
    let parsed;

    if (this._parsing === false) {
      const opts = this.chart.options;
      meta._parsed = data;
      meta._sorted = true;
      meta._hu = false;
      meta._un = !(opts && opts.normalized);
    } else {
      if (isArray(data[start])) {
        parsed = this.parseArrayData(meta, data, start, count);
      } else if (isObject(data[start])) {
        parsed = this.parseObjectData(meta, data, start, count);
      } else {
        parsed = this.parsePrimitiveData(meta, data, start, count);
      }
      const replace = full && parsed.length === count && meta._parsed.length <= count && parsed !== data;
      meta._un = false;
      commitParsed(meta, parsed, start, count, replace, full);
    }

    if (_stacked) {
      updateStacks(this, meta._parsed, start, count);
    }
  }

  /**
	 * Parse array of primitive values
	 * @param {object} meta - dataset meta
	 * @param {array} data - data array. Example [1,3,4]
	 * @param {number} start - start index
	 * @param {number} count - number of items to parse
	 * @returns {object} parsed item - item containing index and a parsed value
	 * for each scale id.
	 * Example: {xScale0: 0, yScale0: 1}
	 * @protected
	 */
  parsePrimitiveData(meta, data, start, count) {
    const {iScale, vScale} = meta;
    const iAxis = iScale.axis;
    const vAxis = vScale.axis;
    const labels = iScale.getLabels();
    const singleScale = iScale === vScale;
    const vLin = isLinearParse(vScale);
    const xy = !singleScale && iAxis === 'x' && vAxis === 'y';
    const parsed = new Array(count);

    for (let i = 0; i < count; ++i) {
      const index = i + start;
      const iVal = singleScale || iScale.parse(labels[index], index);
      const vVal = parseVal(vScale, vLin, data[index], index);
      parsed[i] = xy ? {x: iVal, y: vVal} : {[iAxis]: iVal, [vAxis]: vVal};
    }
    return parsed;
  }

  /**
	 * Parse array of arrays
	 * @param {object} meta - dataset meta
	 * @param {array} data - data array. Example [[1,2],[3,4]]
	 * @param {number} start - start index
	 * @param {number} count - number of items to parse
	 * @returns {object} parsed item - item containing index and a parsed value
	 * for each scale id.
	 * Example: {x: 0, y: 1}
	 * @protected
	 */
  parseArrayData(meta, data, start, count) {
    const {xScale, yScale} = meta;
    const parsed = new Array(count);
    let i, ilen, index, item;

    for (i = 0, ilen = count; i < ilen; ++i) {
      index = i + start;
      item = data[index];
      parsed[i] = {
        x: xScale.parse(item[0], index),
        y: yScale.parse(item[1], index)
      };
    }
    return parsed;
  }

  /**
	 * Parse array of objects
	 * @param {object} meta - dataset meta
	 * @param {array} data - data array. Example [{x:1, y:5}, {x:2, y:10}]
	 * @param {number} start - start index
	 * @param {number} count - number of items to parse
	 * @returns {object} parsed item - item containing index and a parsed value
	 * for each scale id. _custom is optional
	 * Example: {xScale0: 0, yScale0: 1, _custom: {r: 10, foo: 'bar'}}
	 * @protected
	 */
  parseObjectData(meta, data, start, count) {
    const {xScale, yScale} = meta;
    const {xAxisKey = 'x', yAxisKey = 'y'} = this._parsing;
    const xSimple = isSimpleKey(xAxisKey);
    const ySimple = isSimpleKey(yAxisKey);
    const xLin = isLinearParse(xScale);
    const yLin = isLinearParse(yScale);
    const parsed = new Array(count);

    for (let i = 0; i < count; ++i) {
      const index = i + start;
      const item = data[index];
      const ok = !isNullOrUndef(item);
      parsed[i] = {
        x: parseVal(xScale, xLin, xSimple ? (ok ? item[xAxisKey] : undefined) : resolveObjectKey(item, xAxisKey), index),
        y: parseVal(yScale, yLin, ySimple ? (ok ? item[yAxisKey] : undefined) : resolveObjectKey(item, yAxisKey), index)
      };
    }
    return parsed;
  }

  /**
	 * @protected
	 */
  getParsed(index) {
    return this._cachedMeta._parsed[index];
  }

  /**
	 * @protected
	 */
  getDataElement(index) {
    return this._cachedMeta.data[index];
  }

  /**
	 * @protected
	 */
  applyStack(scale, parsed, mode) {
    const axis = scale.axis;
    return applyStack(this.chart._sortedMetasets, parsed._stacks[axis]._visualValues, parsed[axis], this._cachedMeta.index, mode);
  }

  /**
	 * @protected
	 */
  updateRangeFromParsed(range, scale, parsed, stack) {
    const parsedValue = parsed[scale.axis];
    let value = parsedValue === null ? NaN : parsedValue;
    const values = stack && parsed._stacks[scale.axis];
    if (stack && values) {
      value = applyStack(this.chart._sortedMetasets, values, parsedValue, this._cachedMeta.index);
    }
    range.min = Math.min(range.min, value);
    range.max = Math.max(range.max, value);
  }

  /**
	 * @protected
	 */
  getMinMax(scale, canStack) {
    const meta = this._cachedMeta;
    const _parsed = meta._parsed;
    const sorted = meta._sorted && scale === meta.iScale;
    const otherScale = this._getOtherScale(scale);
    const stack = canStack && !meta.hidden && meta._stacked;
    const {min: otherMin, max: otherMax} = getUserBounds(otherScale);
    const scaleAxis = scale.axis;
    const otherAxis = otherScale.axis;
    let start = 0;
    let end = _parsed.length;
    if (otherMin > -Infinity || otherMax < Infinity) {
      const slice = () => {
        if (sorted || !end || !meta._sorted || (meta._hu | meta._un) || otherScale !== meta.iScale
          || !isFinite(_parsed[0][otherAxis]) || !isFinite(_parsed[end - 1][otherAxis])) {
          return;
        }
        if (otherMin > -Infinity) {
          start = _lookupByKey(_parsed, otherAxis, otherMin).lo;
        }
        if (otherMax < Infinity) {
          end = _lookupByKey(_parsed, otherAxis, otherMax, true).hi + 1;
        }
      };
      slice();
    }

    if (!sorted && !stack && this.updateRangeFromParsed === DatasetController.prototype.updateRangeFromParsed) {
      return getMinMaxUnstacked(_parsed, start, end, scaleAxis, otherAxis, otherMin, otherMax);
    }

    const range = {min: Infinity, max: -Infinity};
    const scan = (step) => {
      for (let i = step > 0 ? start : end - 1; i >= start && i < end; i += step) {
        const parsed = _parsed[i];
        const other = parsed[otherAxis];
        if (isFinite(parsed[scaleAxis]) && !(otherMin > other || otherMax < other)) {
          this.updateRangeFromParsed(range, scale, parsed, stack);
          if (sorted) {
            return;
          }
        }
      }
    };
    scan(1);
    if (sorted) {
      scan(-1);
    }
    return range;
  }

  getAllParsedValues(scale) {
    const parsed = this._cachedMeta._parsed;
    const values = [];
    let i, ilen, value;

    for (i = 0, ilen = parsed.length; i < ilen; ++i) {
      value = parsed[i][scale.axis];
      if (isFinite(value)) {
        values.push(value);
      }
    }
    return values;
  }

  /**
	 * @return {number|boolean}
	 * @protected
	 */
  getMaxOverflow() {
    return false;
  }

  /**
	 * @protected
	 */
  getLabelAndValue(index) {
    const meta = this._cachedMeta;
    const iScale = meta.iScale;
    const vScale = meta.vScale;
    const parsed = this.getParsed(index);
    return {
      label: iScale ? '' + iScale.getLabelForValue(parsed[iScale.axis]) : '',
      value: vScale ? '' + vScale.getLabelForValue(parsed[vScale.axis]) : ''
    };
  }

  /**
	 * @private
	 */
  _update(mode) {
    const {chart, _cachedMeta: meta} = this;
    if (_isDirect(this, mode)) {
      if (mode === 'reset') {
        _cancelAnims(chart, this._sharedOptions);
      }
      if (meta._ax > 1) {
        meta._ax = 0;
      }
      if (meta.$animations) {
        _cancelAnims(chart, meta, {visible: chart.isDatasetVisible(this.index)});
      }
    }
    this.update(mode || 'default');
    const clip = this.options.clip;
    meta._clip = toClip(clip === undefined ? defaultClip(meta.xScale, meta.yScale, this.getMaxOverflow()) : clip);
  }

  /**
	 * @param {string} mode
	 */
  update(mode) {} // eslint-disable-line no-unused-vars

  draw() {
    const ctx = this._ctx;
    const meta = this._cachedMeta;
    let elements = meta.data || [];
    const area = this.chart.chartArea;
    const active = [];
    let start = valueOrDefault(this._drawStart, 0);
    let count = this._drawCount || (elements.length - start);
    const drawActiveElementsOnTop = this.options.drawActiveElementsOnTop;
    let i;

    drawDatasetElement(meta, ctx, area, start, count);

    const fast = getFastPoints(this, meta._st, elements, start, start + count);
    if (fast) {
      elements = fast;
      start = 0;
      count = fast.length;
    }

    for (i = start; i < start + count; ++i) {
      const element = elements[i];
      if (element.hidden) {
        continue;
      }
      if (element.active && drawActiveElementsOnTop) {
        active.push(element);
      } else {
        element.draw(ctx, area);
      }
    }

    for (i = 0; i < active.length; ++i) {
      active[i].draw(ctx, area);
    }
  }

  /**
	 * Returns a set of predefined style properties that should be used to represent the dataset
	 * or the data if the index is specified
	 * @param {number} index - data index
	 * @param {boolean} [active] - true if hover
	 * @return {object} style object
	 */
  getStyle(index, active) {
    const mode = active ? 'active' : 'default';
    return index === undefined && this._cachedMeta.dataset
      ? this.resolveDatasetElementOptions(mode)
      : this.resolveDataElementOptions(index || 0, mode);
  }

  /**
	 * @protected
	 */
  getContext(index, active, mode) {
    const dataset = this.getDataset();
    let context;
    if (index >= 0 && index < this._cachedMeta.data.length) {
      const element = this._cachedMeta.data[index];
      context = element.$context ||
        (element.$context = createDataContext(this.getContext(), index, element));
      context.parsed = this.getParsed(index);
      context.raw = dataset.data[index];
      context.index = context.dataIndex = index;
    } else {
      context = this.$context ||
        (this.$context = createDatasetContext(this.chart.getContext(), this.index));
      context.dataset = dataset;
      context.index = context.datasetIndex = this.index;
    }

    context.active = !!active;
    context.mode = mode;
    return context;
  }

  /**
	 * @param {string} [mode]
	 * @protected
	 */
  resolveDatasetElementOptions(mode) {
    return this._resolveElementOptions(this.datasetElementType.id, mode);
  }

  /**
	 * @param {number} index
	 * @param {string} [mode]
	 * @protected
	 */
  resolveDataElementOptions(index, mode) {
    return this._resolveElementOptions(this.dataElementType.id, mode, index);
  }

  /**
	 * @private
	 */
  _resolveElementOptions(elementType, mode = 'default', index) {
    const active = mode === 'active';
    const cache = this._cachedDataOpts;
    const cacheKey = elementType + '-' + mode;
    const a0 = this.enableOptionSharing && defined(index) && this._resolveAnimations(-1, 'default');
    const sharing = a0 && (mode === 'default' || isDirectUpdateMode(mode) ? a0 : this._resolveAnimations(-1, mode));
    this._cachedMeta._na = sharing && !sharing._properties.size;
    const cached = readCached(this, cache, cacheKey, index, sharing, active, mode);
    if (cached) {
      return cached;
    }
    const config = this.chart.config;
    const scopeKeys = config.datasetElementScopeKeys(this._type, elementType);
    const prefixes = active ? [`${elementType}Hover`, 'hover', elementType, ''] : [elementType, ''];
    const scopes = config.getOptionScopes(this.getDataset(), scopeKeys);
    const names = Object.keys(defaults.elements[elementType]);
    const context = () => this.getContext(index, active, mode);
    const values = config.resolveNamedOptions(scopes, names, context, prefixes);
    return storeOpts(this, cache, cacheKey, values, sharing, config, scopes, prefixes, names, index);
  }


  /**
	 * @private
	 */
  _resolveAnimations(index, transition, active) {
    const chart = this.chart;
    const cache = this._cachedDataOpts;
    const cacheKey = `animation-${transition}`;
    const cached = cache[cacheKey];
    const check = index === -1;
    if (cached || (check && cached === false)) {
      return cached;
    }
    let options;
    if (chart.options.animation !== false) {
      const config = chart.config;
      const scopes = config.getOptionScopes(this.getDataset(), config.datasetAnimationScopeKeys(this._type, transition));
      options = config.createResolver(scopes);
      if (cached === false || _animationsNeedContext(options)) {
        cache[cacheKey] = false;
        return check ? false : new Animations(chart, config.createResolver(scopes, this.getContext(index, active, transition)).animations);
      }
    }
    return (cache[cacheKey] = Object.freeze(new Animations(chart, options && options.animations)));
  }

  /**
	 * Utility for getting the options object shared between elements
	 * @protected
	 */
  getSharedOptions(options) {
    if (!options.$shared) {
      return;
    }
    return this._sharedOptions || (this._sharedOptions = Object.assign({}, options));
  }

  /**
	 * Utility for determining if `options` should be included in the updated properties
	 * @protected
	 */
  includeOptions(mode, sharedOptions) {
    return !sharedOptions || _isDirect(this, mode);
  }

  /**
   * @todo v4, rename to getSharedOptions and remove excess functions
   */
  _getSharedOptions(start, mode) {
    const firstOpts = this.resolveDataElementOptions(start, mode);
    const previouslySharedOptions = this._sharedOptions;
    const sharedOptions = this.getSharedOptions(firstOpts);
    const meta = this._cachedMeta;
    const reset = mode === 'reset';
    const newlyShared = !!(sharedOptions && (sharedOptions !== previouslySharedOptions || meta._ns));
    const includeOptions = this.includeOptions(mode, sharedOptions) || newlyShared;
    this.updateSharedOptions(sharedOptions, mode, firstOpts);
    if (!sharedOptions) {
      _cancelAnims(this.chart, previouslySharedOptions);
      this._sharedOptions = undefined;
      meta._st = meta._ns = false;
    } else if (newlyShared) {
      if (!reset && _isDirect(this, mode)) {
        meta._st = undefined;
      }
      meta._ns = reset && meta._st === false;
    }
    meta._fs = newlyShared && !reset;
    return {sharedOptions, includeOptions};
  }

  /**
	 * Utility for updating an element with new properties, using animations when appropriate.
	 * @protected
	 */
  updateElement(element, index, properties, mode) {
    if (updateTarget(this, element, index, properties, mode)) {
      const meta = this._cachedMeta;
      const iScale = meta.iScale;
      if (iScale && iScale.axis in properties) {
        meta._ax = 1;
      }
    }
  }

  /**
	 * Utility to animate the shared options, that are potentially affecting multiple elements.
	 * @protected
	 */
  updateSharedOptions(sharedOptions, mode, newOptions) {
    if (sharedOptions && mode !== 'reset') {
      updateTarget(this, sharedOptions, undefined, newOptions, mode);
    }
  }

  /**
	 * @private
	 */
  _setStyle(element, index, mode, active) {
    element.active = active;
    const options = this.getStyle(index, active);
    this._resolveAnimations(index, mode, active).update(element, {
      // When going from active to inactive, we need to update to the shared options.
      // This way the once hovered element will end up with the same original shared options instance, after animation.
      options: (!active && this.getSharedOptions(options)) || options
    });
    const shared = this._sharedOptions;
    const meta = this._cachedMeta;
    const styled = meta._st;
    if (shared && styled !== false && element._pt) {
      if (active || element.options !== shared) {
        (styled || (meta._st = new Map())).set(element, index);
      } else if (styled) {
        styled.delete(element);
      }
    }
  }

  removeHoverStyle(element, datasetIndex, index) {
    this._setStyle(element, index, 'active', false);
  }

  setHoverStyle(element, datasetIndex, index) {
    this._setStyle(element, index, 'active', true);
  }

  /**
	 * @private
	 */
  _removeDatasetHoverStyle() {
    const element = this._cachedMeta.dataset;

    if (element) {
      this._setStyle(element, undefined, 'active', false);
    }
  }

  /**
	 * @private
	 */
  _setDatasetHoverStyle() {
    const element = this._cachedMeta.dataset;

    if (element) {
      this._setStyle(element, undefined, 'active', true);
    }
  }

  /**
	 * @private
	 */
  _resyncElements(resetNewElements) {
    const data = this._data;
    const meta = this._cachedMeta;
    const elements = meta.data;

    // Apply changes detected through array listeners. The inserted elements are
    // parsed and reset only after all the changes, so that the data is parsed in order.
    const newElements = this._newElements = [];
    for (const [method, arg1, arg2] of this._syncList) {
      this[method](arg1, arg2);
    }
    this._syncList = [];
    this._newElements = undefined;

    const numMeta = elements.length;
    const numData = data.length;
    const count = Math.min(numData, numMeta);

    if (count) {
      // TODO: It is not optimal to always parse the old data
      // This is done because we are not detecting direct assignments:
      // chart.data.datasets[0].data[5] = 10;
      // chart.data.datasets[0].data[5].y = 10;
      this.parse(0, count);
    }

    let initNew = resetNewElements !== false;
    if (!initNew && meta._scaleRanges && meta.iScale) {
      const bounds = meta.iScale.getUserBounds();
      initNew = bounds.minDefined || bounds.maxDefined;
    }
    if (numData > numMeta) {
      this._insertElements(numMeta, numData - numMeta, initNew);
    } else if (numData < numMeta) {
      this._removeElements(numData, numMeta - numData);
    }

    if (initNew) {
      this._resetElements(newElements);
    }
  }

  /**
	 * Resets the given elements that are still in the dataset, in contiguous runs.
	 * @private
	 */
  _resetElements(elements) {
    if (!elements.length) {
      return;
    }
    const data = this._cachedMeta.data;
    const items = new Set(elements);
    let start = -1;
    for (let i = 0; i <= data.length; i++) {
      const isNew = i < data.length && items.has(data[i]);
      if (isNew && start < 0) {
        start = i;
      } else if (!isNew && start >= 0) {
        initElements(this, start, i - start);
        start = -1;
      }
    }
  }

  /**
	 * @private
	 */
  _insertElements(start, count, resetNewElements = true) {
    const meta = this._cachedMeta;
    const data = meta.data;
    const end = start + count;
    let i;

    const move = (arr) => {
      arr.length += count;
      for (i = arr.length - 1; i >= end; i--) {
        arr[i] = arr[i - count];
      }
    };
    move(data);

    const ElementType = this.dataElementType;
    for (i = start; i < end; ++i) {
      data[i] = new ElementType();
    }

    if (this._parsing) {
      move(meta._parsed);
    }
    if (meta._sx) {
      move(meta._sx);
      meta._sx.fill(UNSET, start, end);
    }

    const newElements = this._newElements;
    if (newElements) {
      // Inserted from the sync list: _resyncElements parses and resets these later
      for (i = start; i < end; ++i) {
        newElements.push(data[i]);
      }
      return;
    }

    this.parse(start, count);

    if (resetNewElements) {
      initElements(this, start, count);
    }
  }

  updateElements(element, start, count, mode) {} // eslint-disable-line no-unused-vars

  /**
	 * @private
	 */
  _removeElements(start, count) {
    const meta = this._cachedMeta;
    const data = this._data;
    if (meta._sx) {
      meta._sx.splice(start, count);
    }
    if (this._parsing) {
      const removed = meta._parsed.splice(start, count);
      if (meta._stacked) {
        clearStacks(meta, removed);
      }
    } else if (meta._stacked) {
      const removed = data && data._chartjs && data._chartjs._r;
      clearStacks(meta, removed);
      if (!removed) {
        updateStacks(this, data, 0, data.length);
      }
    }
    const removed = meta.data.splice(start, count);
    const styled = meta._st;
    if (styled) {
      removed.forEach(el => styled.delete(el));
    }
    _cancelAnims(this.chart, removed);
  }

  /**
	 * @private
   */
  _sync(args) {
    if (this._parsing) {
      this._syncList.push(args);
    } else {
      const [method, arg1, arg2] = args;
      this[method](arg1, arg2);
    }
    this.chart._dataChanges.push([this.index, ...args]);
  }

  _onDataPush() {
    const count = arguments.length;
    this._sync(['_insertElements', this.getDataset().data.length - count, count]);
  }

  _onDataPop() {
    // The listener runs after the pop, so the length is the index of the removed item.
    // The elements may not be synced yet, when earlier changes are still queued.
    this._sync(['_removeElements', this.getDataset().data.length, 1]);
  }

  _onDataShift() {
    this._sync(['_removeElements', 0, 1]);
  }

  _onDataSplice(start, count) {
    if (count) {
      this._sync(['_removeElements', start, count]);
    }
    const newCount = arguments.length - 2;
    if (newCount > 0) {
      this._sync(['_insertElements', start, newCount]);
    }
  }

  _onDataUnshift() {
    this._sync(['_insertElements', 0, arguments.length]);
  }
}

origGetCtx = /** @type {any} */ (DatasetController.prototype).getContext;
