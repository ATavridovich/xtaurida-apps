/// <reference lib="dom" />
import type { XtformNode } from '../types';
import { draftStatusClass, escapeHtml } from '../htmlHelpers';
import { parseNodeType } from '../../src/components/nodeType';

/** Renders one node to an HTML string. */
export type ComponentRenderer = (node: XtformNode) => string;

/** Utilities handed to a custom view's `render`. */
export interface ViewHelpers {
  escapeHtml(text: string): string;
  /** Renders a child node with whichever renderer or view applies to it. */
  renderChild(node: XtformNode): string;
}

/**
 * Operations a custom view may perform on the data model. They map onto the
 * same edit messages the standard components send, so a view never writes
 * the document directly.
 */
export interface ViewHost {
  updateValue(uuid: string, value: unknown): void;
  updateTableCell(tableUuid: string, rowUuid: string, columnUuid: string, value: unknown): void;
  addTableRow(tableUuid: string): void;
  deleteTableRow(tableUuid: string, rowUuid: string): void;
}

/** A custom presentation of a standard component (`type: Base/View`). */
export interface CustomView {
  /** Returns the HTML of the node; it is wrapped in a selectable component element. */
  render(node: XtformNode, helpers: ViewHelpers): string;
  /** Optional hook, called with the wrapper element after the form is in the DOM. */
  mount?(element: HTMLElement, node: XtformNode, host: ViewHost): void;
}

interface RegisteredView {
  file: string;
  view: CustomView;
}

const renderers = new Map<string, ComponentRenderer>();
const views = new Map<string, RegisteredView>();
let pendingMounts: XtformNode[] = [];

const helpers: ViewHelpers = { escapeHtml, renderChild: node => renderNode(node) };

/** Associates a component type with its renderer; a later call for the same type replaces the earlier one. */
export function registerRenderer(type: string, renderer: ComponentRenderer): void {
  renderers.set(type, renderer);
}

/**
 * Registers a custom view under its full type (e.g. `Table/GanttTable`).
 * `file` identifies the source file so that a reloaded file can drop its
 * previous registrations. A later call for the same type replaces the earlier one.
 */
export function registerView(type: string, view: CustomView, file = ''): void {
  views.set(type, { file, view });
}

/** Removes every view registered by `file`. */
export function unregisterViewsFromFile(file: string): void {
  for (const [type, entry] of views) {
    if (entry.file === file) {
      views.delete(type);
    }
  }
}

/**
 * Renders a node with the custom view registered for its full type; if there
 * is none, or it throws, with the renderer of its base type; and with a
 * placeholder if even that is unknown.
 */
export function renderNode(node: XtformNode): string {
  const entry = views.get(node.type);
  if (entry) {
    try {
      const html = entry.view.render(node, helpers);
      if (entry.view.mount) {
        pendingMounts.push(node);
      }
      return `<div class="xtform-component xtform-custom-view${draftStatusClass(node)}" data-uuid="${escapeHtml(node.uuid)}" data-view="${escapeHtml(node.type)}">${html}</div>`;
    } catch (error) {
      console.error(`XTForm view ${node.type} failed to render`, error);
    }
  }
  const renderer = renderers.get(parseNodeType(node.type).base);
  return renderer ? renderer(node) : renderUnknown(node);
}

/** Forgets nodes queued for `mount`; call before rendering a new form. */
export function resetPendingMounts(): void {
  pendingMounts = [];
}

/** Calls `mount` of every custom view rendered since the last reset; a failing view does not affect the others. */
export function mountRenderedViews(root: ParentNode, host: ViewHost): void {
  const nodes = pendingMounts;
  pendingMounts = [];
  for (const node of nodes) {
    const element = Array.from(root.querySelectorAll<HTMLElement>('.xtform-custom-view')).find(el => el.dataset.uuid === node.uuid);
    if (!element) {
      continue;
    }
    try {
      views.get(node.type)?.view.mount?.(element, node, host);
    } catch (error) {
      console.error(`XTForm view ${node.type} failed to mount`, error);
    }
  }
}

function renderUnknown(node: XtformNode): string {
  return `
    <div class="xtform-component-unknown xtform-component" data-uuid="${node.uuid}">
      Unknown component type: ${escapeHtml(node.type)}
    </div>
  `;
}
