import type { XtformNode } from '../types';
import { escapeHtml } from '../htmlHelpers';

/** Renders one node to an HTML string. */
export type ComponentRenderer = (node: XtformNode) => string;

const renderers = new Map<string, ComponentRenderer>();

/** Associates a component type with its renderer; a later call for the same type replaces the earlier one. */
export function registerRenderer(type: string, renderer: ComponentRenderer): void {
  renderers.set(type, renderer);
}

/** Renders a node with the renderer registered for its type, or a placeholder for unknown types. */
export function renderNode(node: XtformNode): string {
  const renderer = renderers.get(node.type);
  return renderer ? renderer(node) : renderUnknown(node);
}

function renderUnknown(node: XtformNode): string {
  return `
    <div class="xtform-component-unknown xtform-component" data-uuid="${node.uuid}">
      Unknown component type: ${escapeHtml(node.type)}
    </div>
  `;
}
