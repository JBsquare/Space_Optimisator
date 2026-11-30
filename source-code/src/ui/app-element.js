import { LitElement } from 'lit';

/**
 * Base class of every Web Component of the app.
 *
 * - Renders into the light DOM, so the global stylesheet (Tailwind utilities and theme variables)
 *   styles the component's markup directly.
 * - The host element itself is `display: contents`: it generates no box, so a component lays out
 *   exactly as if its markup were written in place (flex, grid and spacing utilities of the parent
 *   apply to the component's own root elements).
 *
 * Reactive properties must be declared in `static properties` and initialised in the constructor
 * (never as class fields, which would shadow Lit's accessors).
 */
export class AppElement extends LitElement {
  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    this.style.display = 'contents';
  }
}

/**
 * Defines a custom element once (the single-file build and hot reloads may evaluate a module twice).
 * @param {string} name
 * @param {CustomElementConstructor} ctor
 */
export function define(name, ctor) {
  if (!customElements.get(name)) customElements.define(name, ctor);
}
