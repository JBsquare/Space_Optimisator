import { html } from 'lit';
import { Moon, Sun } from '../ui/icon-data.js';
import { AppElement, define } from '../ui/app-element.js';
import { icon } from '../ui/icons.js';

/** Dark / high-contrast light theme switch. */
export class ThemeToggle extends AppElement {
  static properties = {
    theme: { attribute: false },
    onToggle: { attribute: false },
    className: { attribute: false },
  };

  constructor() {
    super();
    /** @type {'dark' | 'light'} */
    this.theme = 'dark';
    /** @type {(() => void) | undefined} */
    this.onToggle = undefined;
    /** @type {string} */
    this.className = '';
  }

  render() {
    const isDark = this.theme === 'dark';
    const label = isDark ? 'Switch to high-contrast light theme' : 'Switch to dark theme';
    return html`<div class="flex items-center gap-2 ${this.className}">
      <button
        id="theme-toggle-btn"
        type="button"
        role="switch"
        aria-checked=${String(!isDark)}
        aria-label=${label}
        title=${label}
        @click=${() => this.onToggle?.()}
        class="relative inline-flex items-center gap-1.5 p-1 rounded-sm border border-[var(--color-outline-variant)] bg-[var(--color-surface-low)] hover:bg-[var(--color-surface-high)] hover:border-[var(--color-primary)] transition-all cursor-pointer select-none group"
      >
        <span
          class="flex items-center gap-1 px-2 py-1 rounded-xs text-xs font-medium transition-all ${isDark
            ? 'bg-[var(--color-surface-high)] text-[var(--color-primary)] shadow-xs font-semibold'
            : 'text-[var(--color-on-surface-variant)] opacity-70 group-hover:opacity-100'}"
        >
          ${icon(Moon, 'w-3.5 h-3.5')}
          <span class="hidden sm:inline">Dark</span>
        </span>
        <span
          class="flex items-center gap-1 px-2 py-1 rounded-xs text-xs font-medium transition-all ${!isDark
            ? 'bg-[var(--color-surface)] text-[var(--color-primary)] shadow-xs font-semibold'
            : 'text-[var(--color-on-surface-variant)] opacity-70 group-hover:opacity-100'}"
        >
          ${icon(Sun, 'w-3.5 h-3.5')}
          <span class="hidden sm:inline">High Contrast Light</span>
        </span>
      </button>
    </div>`;
  }
}
define('ing-theme-toggle', ThemeToggle);
