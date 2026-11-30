import { html } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';

/** @typedef {[string, Record<string, string | number>][]} IconNode */

const esc = (/** @type {unknown} */ v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const STYLE_PROPS = (/** @type {Record<string, string | number>} */ style) =>
  Object.entries(style)
    .map(([k, v]) => `${k.startsWith('--') ? k : k.replace(/[A-Z]/g, m => '-' + m.toLowerCase())}:${v}`)
    .join(';');

/**
 * Renders an icon of the app's icon set (24×24 view box, 2px stroke,
 * `currentColor`), plus the given classes. Import the icon data from './icon-data.js':
 * `icon(Moon, 'w-4 h-4')`.
 * @param {IconNode} node Icon outline exported by icon-data.js
 * @param {string} [className] Extra classes (sizes, colours…)
 * @param {{ style?: Record<string, string | number>, label?: string, title?: string, strokeWidth?: number }} [options]
 *   `label` sets aria-label (otherwise the icon is aria-hidden); `title` adds a native tooltip.
 */
export function icon(node, className = '', options = {}) {
  const { style, label, title, strokeWidth = 2 } = options;
  const children = node.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${esc(v)}"`).join(' ')}></${tag}>`).join('');
  const attrs = [
    'xmlns="http://www.w3.org/2000/svg"',
    'width="24"',
    'height="24"',
    'viewBox="0 0 24 24"',
    'fill="none"',
    'stroke="currentColor"',
    `stroke-width="${strokeWidth}"`,
    'stroke-linecap="round"',
    'stroke-linejoin="round"',
    `class="lucide${className ? ' ' + esc(className) : ''}"`,
    style ? `style="${esc(STYLE_PROPS(style))}"` : '',
    label ? `aria-label="${esc(label)}"` : 'aria-hidden="true"',
  ]
    .filter(Boolean)
    .join(' ');
  const titleEl = title ? `<title>${esc(title)}</title>` : '';
  return html`${unsafeHTML(`<svg ${attrs}>${titleEl}${children}</svg>`)}`;
}
