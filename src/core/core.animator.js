import {requestAnimFrame} from '../helpers/helpers.extras.js';
import {isArray} from '../helpers/helpers.core.js';

/**
 * @typedef { import('./core.animation.js').default } Animation
 * @typedef { import('./core.controller.js').default } Chart
 */

const LINE_PROPS = new Set([
  'x', 'y', 'skip', 'stop', 'cp1x', 'cp1y', 'cp2x', 'cp2y',
  'tension', 'capBezierPoints', 'spanGaps', 'stepped', 'cubicInterpolationMode', 'borderDash'
]);

const isLineAnim = (chart, item) => item._target !== chart.tooltip && LINE_PROPS.has(item._prop);

function hasLineAnim(chart, items) {
  for (let i = 0; i < items.length; ++i) {
    if (isLineAnim(chart, items[i])) {
      return true;
    }
  }
  return false;
}

function tickItems(chart, anims, date) {
  const items = anims.items;
  let draw = false;
  let lineGeom = false;
  anims._d = false;

  for (let i = items.length - 1; i >= 0; --i) {
    const item = items[i];
    if (item._active) {
      if (item._total > anims.duration) {
        // if the animation has been updated and its duration prolonged,
        // update to total duration of current animations run (for progress event)
        anims.duration = item._total;
      }
      item.tick(date);
      draw = true;
      lineGeom = lineGeom || isLineAnim(chart, item);
    } else {
      // Remove the item by replacing it with last item and removing the last
      // A lot faster than splice.
      items[i] = items[items.length - 1];
      items.pop();
    }
  }
  anims._lg = lineGeom;
  return draw;
}

function resetMetaOnStop(m) {
  if (m) {
    if (m._ax) {
      m._ax = 2;
    }
    const d = m.dataset;
    if (d && (d._path !== undefined || d._pointsUpdated)) {
      d._path = undefined;
      d._pointsUpdated = false;
    }
  }
}

function getAnims(animator, chart) {
  const anims = animator._charts.get(chart);
  if (!anims) {
    return;
  }
  if (anims._d) {
    anims._d = false;
    if (!(anims.items = anims.items.filter(a => a._active)).length) {
      anims.running = anims.initial = anims._lg = false;
    }
  }
  return anims.items.length && anims;
}

function cancelMap(map, values) {
  if (map) {
    Object.keys(values || map).forEach(k => map[k] && map[k].cancel());
  }
}

/**
 * Please use the module's default export which provides a singleton instance
 * Note: class is export for typedoc
 */
export class Animator {
  constructor() {
    this._request = null;
    this._charts = new Map();
    this._running = false;
    this._lastDate = undefined;
  }

  /**
	 * @private
	 */
  _notify(chart, anims, date, type) {
    const callbacks = anims.listeners[type];
    const numSteps = anims.duration;

    callbacks.forEach(fn => fn({
      chart,
      initial: anims.initial,
      numSteps,
      currentStep: Math.min(date - anims.start, numSteps)
    }));
  }

  /**
	 * @private
	 */
  _refresh() {
    if (this._request) {
      return;
    }
    this._running = true;

    this._request = requestAnimFrame.call(window, () => {
      this._request = null;
      this._update();

      if (this._running) {
        this._refresh();
      }
    });
  }

  /**
	 * @private
	 */
  _update(date = Date.now()) {
    let remaining = 0;

    this._charts.forEach((anims, chart) => {
      if (!anims.running || !anims.items.length) {
        return;
      }
      if (tickItems(chart, anims, date)) {
        chart.draw();
        if (anims.running) {
          this._notify(chart, anims, date, 'progress');
        }
      }
      if (anims.running) {
        const len = anims.items.length;
        if (len) {
          remaining += len;
        } else {
          anims.running = false;
          this._notify(chart, anims, date, 'complete');
          anims.initial = false;
        }
      }
    });

    this._lastDate = date;

    if (remaining === 0 && !this._request) {
      this._running = false;
    }
  }

  /**
	 * @private
	 */
  _getAnims(chart) {
    const charts = this._charts;
    let anims = charts.get(chart);
    if (!anims) {
      anims = {
        running: false,
        initial: true,
        _lg: false,
        items: [],
        listeners: {
          complete: [],
          progress: []
        }
      };
      charts.set(chart, anims);
    }
    return anims;
  }

  /**
	 * @param {Chart} chart
	 * @param {string} event - event name
	 * @param {Function} cb - callback
	 */
  listen(chart, event, cb) {
    this._getAnims(chart).listeners[event].push(cb);
  }

  /**
	 * Add animations
	 * @param {Chart} chart
	 * @param {Animation[]} items - animations
	 */
  add(chart, items) {
    if (!items || !items.length) {
      return;
    }
    const anims = this._getAnims(chart);
    anims.items.push(...items);
    anims._lg = anims._lg || hasLineAnim(chart, items);
  }

  /**
	 * Counts number of active animations for the chart
	 * @param {Chart} chart
	 */
  has(chart) {
    return !!getAnims(this, chart);
  }

  /**
	 * Start animating (all charts)
	 * @param {Chart} chart
	 */
  start(chart) {
    const anims = getAnims(this, chart);
    if (!anims) {
      return;
    }
    anims.running = true;
    anims.start = Date.now();
    anims.duration = anims.items.reduce((acc, cur) => Math.max(acc, cur._duration), 0);
    this._refresh();
  }

  running(chart) {
    const anims = this._running && getAnims(this, chart);
    return !!(anims && anims.running);
  }

  /**
	 * Stop all animations for the chart
	 * @param {Chart} chart
	 */
  stop(chart) {
    const anims = getAnims(this, chart);
    if (!anims) {
      return;
    }
    anims.items.forEach(a => a.cancel());
    anims.items = [];
    anims.running = anims._lg = false;
    for (const m of chart._metasets || []) {
      resetMetaOnStop(m);
    }
    this._notify(chart, anims, Date.now(), 'complete');
  }

  /**
	 * Remove chart from Animator
	 * @param {Chart} chart
	 */
  remove(chart) {
    return this._charts.delete(chart);
  }
}

// singleton instance
const instance = /* #__PURE__ */ new Animator();

/**
 * @param {any} chart
 * @param {any} [target]
 * @param {any} [values]
 */
export function _cancelAnims(chart, target, values) {
  const anims = instance._charts.get(chart);
  if (anims && anims.items.length) {
    anims._d = true;
    if (isArray(target)) {
      target.forEach(el => _cancelAnims(chart, el));
    } else if (target) {
      cancelMap(target.$animations, values);
      const opts = (!values || 'options' in values) && target.options;
      if (opts && !opts.$shared) {
        cancelMap(opts.$animations);
      }
    }
  }
  if (values) {
    Object.assign(target, values);
  }
}

export default instance;
