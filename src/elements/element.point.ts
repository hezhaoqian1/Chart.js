import Element from '../core/core.element.js';
import {_fn, _reg} from '../core/core.fast.js';
import {drawPoint, _isPointInArea} from '../helpers/helpers.canvas.js';
import type {
  CartesianParsedData,
  ChartArea,
  Point,
  PointHoverOptions,
  PointOptions,
} from '../types/index.js';

const XY_PROPS: ['x', 'y'] = ['x', 'y'];

const getXY = (el: PointElement, useFinalPosition?: boolean) => (useFinalPosition && el.$animations) || el.getProps !== _fn[8] ? el.getProps(XY_PROPS, useFinalPosition) : el;

function inRange(el: PointElement, pos: number, axis: 'x' | 'y', useFinalPosition?: boolean) {
  const options = el.options;
  return !!options && Math.abs(pos - getXY(el, useFinalPosition)[axis]) < options.radius + options.hitRadius;
}

type DrawPointEl = PointElement & {hidden?: boolean};

function drawPt(ctx: CanvasRenderingContext2D, opts: PointOptions & PointHoverOptions, el: PointElement, area: ChartArea, halfSize?: number, styled?: boolean) {
  if (el.skip || opts.radius < 0.1 || !_isPointInArea(el, area, halfSize === undefined ? el.size(opts) / 2 : halfSize)) {
    return styled;
  }
  if (!styled) {
    ctx.strokeStyle = opts.borderColor;
    ctx.lineWidth = opts.borderWidth;
    ctx.fillStyle = opts.backgroundColor;
  }
  drawPoint(ctx, opts, el.x, el.y);
  return true;
}

function drawPoints(ctx: CanvasRenderingContext2D, area: ChartArea, elements: DrawPointEl[], start: number, end: number, opts: PointOptions & PointHoverOptions, active: PointElement[], onTop?: boolean) {
  const origSize = _fn[9] as (o?: Partial<PointOptions & PointHoverOptions>) => number;
  const halfSize = origSize(opts) / 2;
  let styled: boolean | undefined;
  for (let i = start; i < end; ++i) {
    const el = elements[i];
    if (el.hidden) {
      continue;
    }
    if (el.active && onTop) {
      active.push(el);
    } else if (el.options !== opts || el.draw !== _fn[3] || el.size !== origSize) {
      el.draw(ctx, area);
      styled = false;
    } else {
      styled = drawPt(ctx, opts, el, area, halfSize, styled);
    }
  }
  return [];
}

export type PointProps = Point

export default class PointElement extends Element<PointProps, PointOptions & PointHoverOptions> {

  static id = 'point';

  declare parsed: CartesianParsedData;
  skip?: boolean;
  stop?: boolean;

  /**
   * @type {any}
   */
  static override defaults = {
    borderWidth: 1,
    hitRadius: 1,
    hoverBorderWidth: 1,
    hoverRadius: 4,
    pointStyle: 'circle',
    radius: 3,
    rotation: 0
  };

  /**
   * @type {any}
   */
  static override defaultRoutes = {
    backgroundColor: 'backgroundColor',
    borderColor: 'borderColor'
  };

  constructor(cfg) {
    super();
    markDraw();

    if (cfg) {
      Object.assign(this, cfg);
    }
  }

  inRange(mouseX: number, mouseY: number, useFinalPosition?: boolean) {
    const options = this.options;
    if (!options) {
      return false;
    }
    const {x, y} = getXY(this, useFinalPosition);
    const dx = mouseX - x;
    const dy = mouseY - y;
    const r = options.hitRadius + options.radius;
    return dx * dx + dy * dy < r * r;
  }

  inXRange(mouseX: number, useFinalPosition?: boolean) {
    return inRange(this, mouseX, 'x', useFinalPosition);
  }

  inYRange(mouseY: number, useFinalPosition?: boolean) {
    return inRange(this, mouseY, 'y', useFinalPosition);
  }

  getCenterPoint(useFinalPosition?: boolean) {
    const {x, y} = getXY(this, useFinalPosition);
    return {x, y};
  }

  size(options?: Partial<PointOptions & PointHoverOptions>) {
    options = options || this.options || {};
    let radius = options.radius || 0;
    radius = Math.max(radius, radius && options.hoverRadius || 0);
    const borderWidth = radius && options.borderWidth || 0;
    return (radius + borderWidth) * 2;
  }

  draw(ctx: CanvasRenderingContext2D, area: ChartArea) {
    drawPt(ctx, this.options, this, area);
  }

  getRange() {
    const options = this.options || {};
    // @ts-expect-error Fallbacks should never be hit in practice
    return options.radius + options.hitRadius;
  }
}

let origPt: unknown[] | 0 = /* #__PURE__ */ ((p = PointElement.prototype) => [p.draw, p.inRange, p.getCenterPoint, p.inXRange, p.inYRange, p.getProps, p.size, drawPoints])();

function markDraw() {
  if (origPt) {
    origPt = _reg(3, origPt);
    (PointElement.prototype as {_pt?: number})._pt = 1;
  }
}
