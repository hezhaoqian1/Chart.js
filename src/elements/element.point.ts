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
    const options = this.options;

    if (this.skip || options.radius < 0.1 || options.pointStyle === false || !_isPointInArea(this, area, this.size(options) / 2)) {
      return;
    }

    ctx.strokeStyle = options.borderColor;
    ctx.lineWidth = options.borderWidth;
    ctx.fillStyle = options.backgroundColor;
    drawPoint(ctx, options, this.x, this.y);
  }

  getRange() {
    const options = this.options || {};
    // @ts-expect-error Fallbacks should never be hit in practice
    return options.radius + options.hitRadius;
  }
}

let origPt: unknown[] | 0 = /* #__PURE__ */ ((p = PointElement.prototype) => [p.draw, p.inRange, p.getCenterPoint, p.inXRange, p.inYRange, p.getProps, p.size])();

function markDraw() {
  if (origPt) {
    origPt = _reg(3, origPt);
    (PointElement.prototype as {_pt?: number})._pt = 1;
  }
}
