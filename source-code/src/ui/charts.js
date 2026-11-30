/**
 * Framework-free SVG charts (Lit Web Components) reproducing the geometry and styling of the
 * recharts charts the app used before: a line chart (cartesian, category X axis, numeric Y axis),
 * a horizontal bar chart (numeric X axis, category Y axis) and a radar chart.
 *
 * Every chart fills its parent like recharts' ResponsiveContainer (100% × 100%): give the parent an
 * explicit height. Sizes are measured with a ResizeObserver; nothing is drawn until the container
 * has a size.
 *
 * Usage:
 *   <ing-line-chart .data=${rows} .xKey=${'day'} .series=${[{ key: 'Marnix', color: 'var(--chart-1)' }]}
 *                   .yMax=${100} .unit=${'%'} .referenceY=${100}></ing-line-chart>
 *   <ing-bar-chart .data=${rows} .categoryKey=${'unit'} .valueKey=${'changes'} .name=${'Floor changes'}></ing-bar-chart>
 *   <ing-radar-chart .data=${[{ subject: 'IB', A: 100 }, …]} .name=${'Compliance (%)'}></ing-radar-chart>
 */
import { html, svg, nothing } from 'lit';
import { AppElement, define } from './app-element.js';

// ---------------------------------------------------------------------------------------------
// Shared helpers

/**
 * Nice tick values, as recharts-scale's getNiceTickValues (tick count 5 by default).
 * @param {number} min
 * @param {number} max
 * @param {number} [tickCount]
 * @param {boolean} [allowDecimals]
 * @returns {number[]}
 */
export function niceTicks(min, max, tickCount = 5, allowDecimals = true) {
  const count = Math.max(tickCount, 2);
  if (min === max) {
    // Same handling as recharts: a single value is spread around itself
    const step = min === 0 ? 1 : Math.abs(min) / (count - 1);
    const base = min === 0 ? 0 : min - Math.floor((count - 1) / 2) * step;
    return Array.from({ length: count }, (_, i) => base + i * step);
  }
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  const { step, tickMin, tickMax } = calculateStep(lo, hi, count, allowDecimals, 0);
  const values = [];
  for (let v = tickMin; v <= tickMax + 0.1 * step; v += step) values.push(round(v));
  return values;
}

/** @param {number} v */
const round = v => Math.round(v * 1e10) / 1e10;

/**
 * @param {number} roughStep
 * @param {boolean} allowDecimals
 * @param {number} correctionFactor
 */
function formatStep(roughStep, allowDecimals, correctionFactor) {
  if (roughStep <= 0) return 0;
  const digitCount = Math.floor(Math.log10(roughStep)) + 1;
  const digitCountValue = 10 ** digitCount;
  const stepRatio = roughStep / digitCountValue;
  const stepRatioScale = digitCount !== 1 ? 0.05 : 0.1;
  const amend = (Math.ceil(round(stepRatio / stepRatioScale)) + correctionFactor) * stepRatioScale;
  const step = round(amend * digitCountValue);
  return allowDecimals ? step : Math.ceil(step);
}

/**
 * @param {number} min
 * @param {number} max
 * @param {number} tickCount
 * @param {boolean} allowDecimals
 * @param {number} correctionFactor
 * @returns {{ step: number, tickMin: number, tickMax: number }}
 */
function calculateStep(min, max, tickCount, allowDecimals, correctionFactor) {
  const step = formatStep((max - min) / (tickCount - 1), allowDecimals, correctionFactor);
  if (!step) return { step: 1, tickMin: min, tickMax: max };
  let middle;
  if (min <= 0 && max >= 0) middle = 0;
  else {
    middle = (min + max) / 2;
    middle = middle - (middle % step);
  }
  let belowCount = Math.ceil(round((middle - min) / step));
  let upCount = Math.ceil(round((max - middle) / step));
  const scaleCount = belowCount + upCount + 1;
  if (scaleCount > tickCount) return calculateStep(min, max, tickCount, allowDecimals, correctionFactor + 1);
  if (scaleCount < tickCount) {
    upCount = max > 0 ? upCount + (tickCount - scaleCount) : upCount;
    belowCount = max > 0 ? belowCount : belowCount + (tickCount - scaleCount);
  }
  return { step, tickMin: round(middle - belowCount * step), tickMax: round(middle + upCount * step) };
}

/** @type {Map<string, number>} */
const textWidthCache = new Map();
/**
 * Width of a word, measured the way recharts measured axis labels: in a hidden span appended to
 * the body, cached per word for the page's lifetime (the first measurement wins). recharts sized
 * the words of the labels drawn in its first pass with the body font and the others with the
 * tick font (11px), because its measurement span kept the last font size it was given; the bar
 * chart reproduces that order so labels wrap at the same words as before.
 * @param {string} text
 * @param {number} [fontSize] Font size in px; omitted = the font inherited from the body
 */
function textWidth(text, fontSize) {
  const cached = textWidthCache.get(text);
  if (cached !== undefined) return cached;
  let span = document.getElementById('chart-measurement-span');
  if (!span) {
    span = document.createElement('span');
    span.id = 'chart-measurement-span';
    span.setAttribute('aria-hidden', 'true');
    Object.assign(span.style, { position: 'absolute', top: '-20000px', left: '0', padding: '0', margin: '0', border: 'none', whiteSpace: 'pre' });
    document.body.appendChild(span);
  }
  span.style.fontSize = fontSize ? `${fontSize}px` : '';
  span.textContent = text;
  const width = span.getBoundingClientRect().width;
  textWidthCache.set(text, width);
  return width;
}

const BREAKING_SPACES = /[ \f\n\r\t\v\u2028\u2029]+/;

/**
 * Measures the words of the category labels in recharts' order: the labels of its first pass
 * (every other row) with the body font, then the remaining words with the tick font.
 * @param {string[]} labels
 * @param {number} fontSize
 */
function primeLabelWidths(labels, fontSize) {
  textWidth('\u00A0');
  labels.forEach((l, i) => i % 2 === 0 && l.split(BREAKING_SPACES).forEach(w => textWidth(w)));
  labels.forEach(l => l.split(BREAKING_SPACES).forEach(w => textWidth(w, fontSize)));
}

/**
 * Splits a label into lines no wider than maxWidth (greedy, on spaces), like recharts' Text.
 * @param {string} text
 * @param {number} maxWidth
 * @returns {string[]}
 */
function wrapText(text, maxWidth) {
  const words = String(text).split(BREAKING_SPACES);
  const space = textWidth('\u00A0');
  /** @type {{ words: string[], width: number }[]} */
  const lines = [];
  for (const w of words) {
    const ww = textWidth(w);
    const last = lines[lines.length - 1];
    if (last && last.width + ww + space < maxWidth) {
      last.words.push(w);
      last.width += ww + space;
    } else {
      lines.push({ words: [w], width: ww });
    }
  }
  return lines.map(l => l.words.join(' '));
}

/**
 * <text> with one tspan per line, vertically centred like recharts (verticalAnchor 'middle').
 * @param {{ x: number, y: number, lines: string[], anchor: string, fill: string, fontSize?: number, fontWeight?: number | string, className?: string, dyFirst?: string, style?: string }} o
 */
function textLines(o) {
  const n = o.lines.length;
  const first = o.dyFirst ?? `${(1 - n) / 2 + 0.355}em`;
  return svg`<text x=${o.x} y=${o.y} stroke="none" font-size=${o.fontSize ?? 11} font-weight=${o.fontWeight ?? nothing} text-anchor=${o.anchor}
    fill=${o.fill} class=${o.className ?? 'recharts-text'} style=${o.style ?? nothing}>${o.lines.map(
      (l, i) => svg`<tspan x=${o.x} dy=${i === 0 ? first : '1em'}>${l}</tspan>`,
    )}</text>`;
}

const TOOLTIP_STYLE =
  'margin:0px;padding:10px;background-color:var(--color-surface-high);border:1px solid var(--color-outline-variant);white-space:nowrap;border-radius:2px;color:var(--color-on-surface);font-size:12px;';

/**
 * Base: a responsive frame (100% × 100% of the parent) measured with a ResizeObserver, plus a
 * hover tooltip.
 */
class ChartElement extends AppElement {
  static properties = {
    _w: { state: true },
    _h: { state: true },
    _hover: { state: true },
  };

  constructor() {
    super();
    /** @type {number} */
    this._w = 0;
    /** @type {number} */
    this._h = 0;
    /** @type {{ x: number, y: number, index: number } | null} */
    this._hover = null;
    /** @type {ResizeObserver | null} */
    this._ro = null;
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._ro?.disconnect();
    this._ro = null;
  }

  firstUpdated() {
    const frame = /** @type {HTMLElement | null} */ (this.querySelector(':scope > .recharts-responsive-container'));
    if (!frame) return;
    const measure = () => {
      const w = frame.clientWidth;
      const h = frame.clientHeight;
      if (w !== this._w || h !== this._h) {
        this._w = w;
        this._h = h;
      }
    };
    this._ro = new ResizeObserver(measure);
    this._ro.observe(frame);
    measure();
  }

  /**
   * @param {import('lit').TemplateResult | typeof nothing} content
   * @param {import('lit').TemplateResult | typeof nothing} [overlay]
   */
  frame(content, overlay = nothing) {
    const w = this._w;
    const h = this._h;
    return html`<div class="recharts-responsive-container" style="width:100%;height:100%;min-width:0">${
      w > 0 && h > 0
        ? html`<div class="recharts-wrapper" style="position:relative;cursor:default;width:${w}px;height:${h}px">${content}${overlay}</div>`
        : nothing
    }</div>`;
  }

  /**
   * Tooltip box (recharts default tooltip look).
   * @param {number} x
   * @param {number} y
   * @param {string} label
   * @param {{ name: string, value: string, color: string }[]} items
   */
  tooltip(x, y, label, items) {
    const left = x + 10 + 180 > this._w ? Math.max(0, x - 190) : x + 10;
    return html`<div class="recharts-tooltip-wrapper" style="pointer-events:none;position:absolute;top:0px;left:0px;transform:translate(${left}px, ${Math.max(
      0,
      y - 20,
    )}px)"><div class="recharts-default-tooltip" style=${TOOLTIP_STYLE}>${label !== ''
      ? html`<p class="recharts-tooltip-label" style="margin:0px">${label}</p>`
      : nothing}<ul class="recharts-tooltip-item-list" style="padding:0px;margin:0px">${items.map(
      it =>
        html`<li class="recharts-tooltip-item" style="display:block;padding-top:4px;padding-bottom:4px;color:${it.color}"><span class="recharts-tooltip-item-name">${it.name}</span><span class="recharts-tooltip-item-separator"> : </span><span class="recharts-tooltip-item-value">${it.value}</span></li>`,
    )}</ul></div></div>`;
  }
}

// ---------------------------------------------------------------------------------------------
// Line chart

/**
 * @typedef {Object} LineSeries
 * @property {string} key Data key of the series in each row (also its legend name)
 * @property {string} color Stroke colour
 */

/**
 * Line chart: one point per row along a category X axis, numeric Y axis from 0.
 * Properties: data (rows), xKey, series, yMax, unit (appended to Y ticks), referenceY (dashed line),
 * legend (show the legend when true), margin, valueFormatter (tooltip values).
 */
export class LineChart extends ChartElement {
  static properties = {
    ...ChartElement.properties,
    data: { attribute: false },
    xKey: { attribute: false },
    series: { attribute: false },
    yMax: { attribute: false },
    unit: { attribute: false },
    referenceY: { attribute: false },
    legend: { attribute: false },
    margin: { attribute: false },
    valueFormatter: { attribute: false },
  };

  constructor() {
    super();
    /** @type {Record<string, any>[]} */
    this.data = [];
    /** @type {string} */
    this.xKey = 'x';
    /** @type {LineSeries[]} */
    this.series = [];
    /** @type {number} */
    this.yMax = 100;
    /** @type {string} */
    this.unit = '';
    /** @type {number | undefined} */
    this.referenceY = undefined;
    /** @type {boolean} */
    this.legend = false;
    /** @type {{ top: number, right: number, bottom: number, left: number }} */
    this.margin = { top: 8, right: 16, bottom: 0, left: -12 };
    /** @type {(v: number) => string} */
    this.valueFormatter = v => `${v}${this.unit}`;
  }

  render() {
    const W = this._w;
    const H = this._h;
    if (!W || !H) return this.frame(nothing);
    const m = this.margin;
    const yAxisWidth = 60;
    const xAxisHeight = 30;
    const legendHeight = this.legend ? 24 : 0;
    const x0 = m.left + yAxisWidth;
    const x1 = W - m.right;
    const y0 = m.top;
    const y1 = H - m.bottom - xAxisHeight - legendHeight;
    const ticks = niceTicks(0, this.yMax, 5, true);
    const dMax = Math.max(this.yMax, ticks[ticks.length - 1]);
    const yOf = (/** @type {number} */ v) => y1 - ((v - 0) / (dMax || 1)) * (y1 - y0);
    const n = this.data.length;
    const xOf = (/** @type {number} */ i) => (n <= 1 ? (x0 + x1) / 2 : x0 + (i * (x1 - x0)) / (n - 1));
    const hover = this._hover;

    const chart = svg`
      <g class="recharts-cartesian-grid"><g class="recharts-cartesian-grid-horizontal">${ticks.map(
        t => svg`<line stroke="var(--chart-grid)" fill="none" x1=${x0} y1=${yOf(t)} x2=${x1} y2=${yOf(t)}></line>`,
      )}</g></g>
      ${hover
        ? svg`<path stroke="#ccc" fill="none" class="recharts-tooltip-cursor" d=${`M${xOf(hover.index)},${y0}L${xOf(hover.index)},${y1}`}></path>`
        : nothing}
      ${this.referenceY !== undefined && this.referenceY <= dMax
        ? svg`<line stroke="var(--chart-axis)" stroke-dasharray="4 4" fill="none" fill-opacity="1" stroke-width="1"
            x1=${x0} y1=${yOf(this.referenceY)} x2=${x1} y2=${yOf(this.referenceY)} class="recharts-reference-line-line"></line>`
        : nothing}
      ${this.series.map(
        s => svg`<path stroke=${s.color} stroke-width="2" fill="none" class="recharts-curve recharts-line-curve"
          d=${this.data.map((r, i) => `${i ? 'L' : 'M'}${xOf(i)},${round(yOf(Number(r[s.key]) || 0))}`).join('')}></path>`,
      )}
      <line stroke="var(--chart-grid)" fill="none" x1=${x0} y1=${y1} x2=${x1} y2=${y1} class="recharts-cartesian-axis-line"></line>
      ${this.series.map(s =>
        this.data.map(
          (r, i) =>
            svg`<circle r=${hover && hover.index === i ? 6 : 4} stroke=${hover && hover.index === i ? '#fff' : 'var(--color-surface)'}
              stroke-width="2" fill=${hover && hover.index === i ? s.color : '#fff'}
              cx=${xOf(i)} cy=${yOf(Number(r[s.key]) || 0)} class="recharts-dot recharts-line-dot"></circle>`,
        ),
      )}
      ${this.data.map((r, i) =>
        textLines({ x: xOf(i), y: y1 + 8, lines: [String(r[this.xKey])], anchor: 'middle', fill: 'var(--chart-axis)', dyFirst: '0.71em' }),
      )}
      ${ticks.map(t => textLines({ x: x0 - 8, y: yOf(t), lines: [`${t}${this.unit}`], anchor: 'end', fill: 'var(--chart-axis)' }))}`;

    const legend = this.legend
      ? html`<div class="recharts-legend-wrapper" style="position:absolute;width:${W - 10}px;height:auto;left:5px;bottom:5px;font-size:11px;color:var(--color-on-surface-variant)"><ul class="recharts-default-legend" style="padding:0px;margin:0px;text-align:center">${this.series.map(
          s =>
            html`<li class="recharts-legend-item" style="display:inline-block;margin-right:10px"><svg class="recharts-surface" width="14" height="14" viewBox="0 0 32 32" style="display:inline-block;vertical-align:middle;margin-right:4px"><path stroke-width="4" fill="none" stroke=${s.color} d="M0,16h10.666666666666666A5.333333333333333,5.333333333333333,0,1,1,21.333333333333332,16H32M21.333333333333332,16A5.333333333333333,5.333333333333333,0,1,1,10.666666666666666,16" class="recharts-legend-icon"></path></svg><span class="recharts-legend-item-text" style="color:${s.color}">${s.key}</span></li>`,
        )}</ul></div>`
      : nothing;

    const tip =
      hover && this.data[hover.index]
        ? this.tooltip(
            xOf(hover.index),
            hover.y,
            String(this.data[hover.index][this.xKey]),
            this.series.map(s => ({ name: s.key, value: this.valueFormatter(Number(this.data[hover.index][s.key]) || 0), color: s.color })),
          )
        : nothing;

    return this.frame(
      html`<svg class="recharts-surface" width=${W} height=${H} viewBox=${`0 0 ${W} ${H}`} style="width:100%;height:100%;display:block"
        @mousemove=${(/** @type {MouseEvent} */ e) => this.onMove(e, x0, x1, y0, y1)} @mouseleave=${() => (this._hover = null)}>${chart}</svg>${legend}`,
      tip,
    );
  }

  /**
   * @param {MouseEvent} e
   * @param {number} x0
   * @param {number} x1
   * @param {number} y0
   * @param {number} y1
   */
  onMove(e, x0, x1, y0, y1) {
    const rect = /** @type {SVGElement} */ (e.currentTarget).getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const n = this.data.length;
    if (x < x0 - 5 || x > x1 + 5 || y < y0 || y > y1 || !n) {
      this._hover = null;
      return;
    }
    const index = n <= 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((x - x0) / (x1 - x0)) * (n - 1))));
    this._hover = { x, y, index };
  }
}
define('ing-line-chart', LineChart);

// ---------------------------------------------------------------------------------------------
// Horizontal bar chart

/**
 * Horizontal bars: one bar per row along a category Y axis, numeric X axis from 0 (integer ticks).
 * Properties: data, categoryKey, valueKey, name (tooltip), color, barSize, categoryWidth (Y axis
 * width), radius (corner radius of the bar end), margin, labelFill.
 */
export class BarChart extends ChartElement {
  static properties = {
    ...ChartElement.properties,
    data: { attribute: false },
    categoryKey: { attribute: false },
    valueKey: { attribute: false },
    name: { attribute: false },
    color: { attribute: false },
    barSize: { attribute: false },
    categoryWidth: { attribute: false },
    radius: { attribute: false },
    margin: { attribute: false },
  };

  constructor() {
    super();
    /** @type {Record<string, any>[]} */
    this.data = [];
    /** @type {string} */
    this.categoryKey = 'category';
    /** @type {string} */
    this.valueKey = 'value';
    /** @type {string} */
    this.name = '';
    /** @type {string} */
    this.color = 'var(--chart-1)';
    /** @type {number} */
    this.barSize = 14;
    /** @type {number} */
    this.categoryWidth = 170;
    /** @type {number} */
    this.radius = 4;
    /** @type {{ top: number, right: number, bottom: number, left: number }} */
    this.margin = { top: 0, right: 28, bottom: 0, left: 8 };
  }

  render() {
    const W = this._w;
    const H = this._h;
    if (!W || !H) return this.frame(nothing);
    const m = this.margin;
    const xAxisHeight = 30;
    const x0 = m.left + this.categoryWidth;
    const x1 = W - m.right;
    const y0 = m.top;
    const y1 = H - m.bottom - xAxisHeight;
    const values = this.data.map(r => Number(r[this.valueKey]) || 0);
    const ticks = niceTicks(0, Math.max(0, ...values), 5, false);
    const dMax = ticks[ticks.length - 1] || 1;
    const xOf = (/** @type {number} */ v) => x0 + (v / dMax) * (x1 - x0);
    const n = this.data.length;
    const band = n ? (y1 - y0) / n : 0;
    const hover = this._hover;
    const rad = this.radius;

    const bar = (/** @type {number} */ i, /** @type {number} */ v) => {
      const top = round(y0 + i * band + (band - this.barSize) / 2);
      const w = xOf(v) - x0;
      const r = Math.min(rad, w, this.barSize / 2);
      const bottom = top + this.barSize;
      const d =
        w <= 0
          ? ''
          : r > 0
            ? `M${x0},${top}L ${x0 + w - r},${top}A ${r},${r},0,0,1,${x0 + w},${top + r}L ${x0 + w},${bottom - r}A ${r},${r},0,0,1,${x0 + w - r},${bottom}L ${x0},${bottom}Z`
            : `M${x0},${top}h ${w}v ${this.barSize}h ${-w}Z`;
      return svg`<path name=${this.name} fill=${this.color} class="recharts-rectangle" d=${d}></path>`;
    };

    const labels = this.data.map(r => String(r[this.categoryKey]));
    primeLabelWidths(labels, 11);

    const chart = svg`
      <g class="recharts-cartesian-grid"><g class="recharts-cartesian-grid-vertical">${ticks.map(
        t => svg`<line stroke="var(--chart-grid)" fill="none" x1=${xOf(t)} y1=${y0} x2=${xOf(t)} y2=${y1}></line>`,
      )}</g></g>
      ${hover
        ? svg`<rect class="recharts-tooltip-cursor" fill="var(--color-surface-high)" x=${x0} y=${y0 + hover.index * band} width=${x1 - x0} height=${band}></rect>`
        : nothing}
      ${values.map((v, i) => bar(i, v))}
      ${ticks.map(t => textLines({ x: xOf(t), y: y1 + 8, lines: [String(t)], anchor: 'middle', fill: 'var(--chart-axis)', dyFirst: '0.71em' }))}
      ${this.data.map((r, i) =>
        textLines({
          x: x0 - 8,
          y: y0 + i * band + band / 2,
          lines: wrapText(labels[i], this.categoryWidth),
          anchor: 'end',
          fill: 'var(--chart-axis)',
        }),
      )}
      ${values.map((v, i) =>
        textLines({
          x: xOf(v) + 5,
          y: y0 + i * band + band / 2,
          lines: [String(v)],
          anchor: 'start',
          fill: '#808080',
          className: 'recharts-text recharts-label',
          style: 'fill: var(--color-on-surface); font-size: 11px;',
        }),
      )}`;

    const tip =
      hover && this.data[hover.index]
        ? this.tooltip(hover.x, hover.y, String(this.data[hover.index][this.categoryKey]), [
            { name: this.name, value: String(values[hover.index]), color: this.color },
          ])
        : nothing;

    return this.frame(
      html`<svg class="recharts-surface" width=${W} height=${H} viewBox=${`0 0 ${W} ${H}`} style="width:100%;height:100%;display:block"
        @mousemove=${(/** @type {MouseEvent} */ e) => {
          const rect = /** @type {SVGElement} */ (e.currentTarget).getBoundingClientRect();
          const x = e.clientX - rect.left;
          const y = e.clientY - rect.top;
          const i = band ? Math.floor((y - y0) / band) : -1;
          this._hover = x >= x0 && x <= x1 && i >= 0 && i < n ? { x, y, index: i } : null;
        }}
        @mouseleave=${() => (this._hover = null)}>${chart}</svg>`,
      tip,
    );
  }
}
define('ing-bar-chart', BarChart);

// ---------------------------------------------------------------------------------------------
// Radar chart

/**
 * Radar chart: one axis per row (`subject`), values on a 0–100 scale.
 * Properties: data [{ subject, A }], name (tooltip), color, outerRadius (share of the available
 * radius, default 0.65), valueKey (default 'A').
 */
export class RadarChart extends ChartElement {
  static properties = {
    ...ChartElement.properties,
    data: { attribute: false },
    name: { attribute: false },
    color: { attribute: false },
    outerRadius: { attribute: false },
    valueKey: { attribute: false },
  };

  constructor() {
    super();
    /** @type {{ subject: string, [key: string]: any }[]} */
    this.data = [];
    /** @type {string} */
    this.name = '';
    /** @type {string} */
    this.color = 'var(--chart-1)';
    /** @type {number} */
    this.outerRadius = 0.65;
    /** @type {string} */
    this.valueKey = 'A';
  }

  render() {
    const W = this._w;
    const H = this._h;
    const n = this.data.length;
    if (!W || !H || !n) return this.frame(nothing);
    const margin = 5;
    const cx = W / 2;
    const cy = H / 2;
    const maxRadius = Math.min(W - 2 * margin, H - 2 * margin) / 2;
    const R = maxRadius * this.outerRadius;
    const RAD = Math.PI / 180;
    const angleOf = (/** @type {number} */ i) => 90 - (360 / n) * i;
    const point = (/** @type {number} */ r, /** @type {number} */ angle) => [cx + Math.cos(-angle * RAD) * r, cy + Math.sin(-angle * RAD) * r];
    const ring = (/** @type {number} */ r) =>
      this.data.map((_, i) => point(r, angleOf(i))).map(([x, y], i) => `${i ? 'L' : 'M'} ${x},${y}`).join('') + 'Z';
    const rings = [0, 0.25, 0.5, 0.75, 1].map(f => R * f);
    const values = this.data.map(d => Math.max(0, Math.min(100, Number(d[this.valueKey]) || 0)));
    const polygon =
      values
        .map((v, i) => point((v / 100) * R, angleOf(i)))
        .map(([x, y], i) => `${i ? 'L' : 'M'}${round4(x)},${round4(y)}`)
        .join('') + `L${round4(point((values[0] / 100) * R, angleOf(0))[0])},${round4(point((values[0] / 100) * R, angleOf(0))[1])}Z`;
    const hover = this._hover;

    const labels = this.data.map((d, i) => {
      const angle = angleOf(i);
      const [x, y] = point(R + 8, angle);
      const cos = Math.cos(-angle * RAD);
      const sin = Math.sin(-angle * RAD);
      const anchor = cos > 1e-5 ? 'start' : cos < -1e-5 ? 'end' : 'middle';
      // Vertical placement as recharts: label above the top axis, below the bottom axes, centred otherwise
      const dy = sin < -0.95 ? '0em' : sin > 0.75 ? '0.71em' : '0.355em';
      return svg`<text stroke="none" font-size="11" font-weight="500" x=${x} y=${y} class="recharts-text recharts-polar-angle-axis-tick-value"
        text-anchor=${anchor} fill="var(--color-on-surface-variant)"><tspan x=${x} dy=${dy}>${d.subject}</tspan></text>`;
    });

    const chart = svg`
      <g class="recharts-polar-grid">
        <g class="recharts-polar-grid-concentric">${rings.map(
          r => svg`<path stroke="var(--color-outline-variant)" stroke-width="1" fill="none" class="recharts-polar-grid-concentric-polygon" d=${ring(r)}></path>`,
        )}</g>
        <g class="recharts-polar-grid-angle">${this.data.map((_, i) => {
          const [x, y] = point(R, angleOf(i));
          return svg`<line stroke="var(--color-outline-variant)" stroke-width="1" fill="none" x1=${cx} y1=${cy} x2=${x} y2=${y}></line>`;
        })}</g>
      </g>
      <path name=${this.name} stroke=${this.color} fill=${this.color} fill-opacity="0.15" class="recharts-polygon" d=${polygon}></path>
      ${hover
        ? (() => {
            const [x, y] = point((values[hover.index] / 100) * R, angleOf(hover.index));
            return svg`<circle r="4" fill=${this.color} stroke="#fff" stroke-width="2" cx=${x} cy=${y}></circle>`;
          })()
        : nothing}
      ${labels}`;

    const tip =
      hover && this.data[hover.index]
        ? this.tooltip(hover.x, hover.y, String(this.data[hover.index].subject), [
            { name: this.name, value: String(values[hover.index]), color: this.color },
          ])
        : nothing;

    return this.frame(
      html`<svg class="recharts-surface" width=${W} height=${H} viewBox=${`0 0 ${W} ${H}`} style="width:100%;height:100%;display:block"
        @mousemove=${(/** @type {MouseEvent} */ e) => {
          const rect = /** @type {SVGElement} */ (e.currentTarget).getBoundingClientRect();
          const x = e.clientX - rect.left;
          const y = e.clientY - rect.top;
          const dist = Math.hypot(x - cx, y - cy);
          if (dist > R + 10) {
            this._hover = null;
            return;
          }
          // Nearest axis by angle
          let deg = Math.atan2(-(y - cy), x - cx) / RAD;
          let best = 0;
          let bestDiff = Infinity;
          for (let i = 0; i < n; i++) {
            const diff = Math.abs(((deg - angleOf(i) + 540) % 360) - 180);
            if (diff < bestDiff) {
              bestDiff = diff;
              best = i;
            }
          }
          this._hover = { x, y, index: best };
        }}
        @mouseleave=${() => (this._hover = null)}>${chart}</svg>`,
      tip,
    );
  }
}
/** @param {number} v */
const round4 = v => Math.round(v * 1e4) / 1e4;
define('ing-radar-chart', RadarChart);
