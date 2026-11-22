import type { XtformNode } from '../types';
import { draftStatusBadgeHtml, draftStatusClass, escapeHtml } from '../htmlHelpers';
import { renderNode } from './registry';

export function renderSection(node: XtformNode): string {
  const childrenHtml = node.items
    ? node.items.map(child => renderNode(child)).join('\n')
    : '';

  return `
    <div class="xtform-section xtform-component${draftStatusClass(node)}" data-uuid="${node.uuid}">
      ${node.label ? `<h2 class="xtform-section-label">${escapeHtml(node.label)}${draftStatusBadgeHtml(node)}</h2>` : ''}
      ${node.description ? `<p class="xtform-description">${escapeHtml(node.description)}</p>` : ''}
      <div class="xtform-section-content">
        ${childrenHtml}
      </div>
    </div>
  `;
}

export function renderCollapsibleSection(node: XtformNode): string {
  const childrenHtml = node.items
    ? node.items.map(child => renderNode(child)).join('\n')
    : '';

  return `
    <details class="xtform-collapsible-section xtform-component${draftStatusClass(node)}" data-uuid="${node.uuid}" open>
      <summary>${node.label ? escapeHtml(node.label) : 'Collapsible Section'}${draftStatusBadgeHtml(node)}</summary>
      ${node.description ? `<p class="xtform-description">${escapeHtml(node.description)}</p>` : ''}
      <div class="xtform-section-content">
        ${childrenHtml}
      </div>
    </details>
  `;
}

export function renderTab(node: XtformNode): string {
  const childrenHtml = node.items
    ? node.items.map(child => renderNode(child)).join('\n')
    : '';

  return `
    <div class="xtform-tab xtform-component${draftStatusClass(node)}" data-uuid="${node.uuid}">
      <div class="xtform-tab-label">${node.label ? escapeHtml(node.label) : 'Tab'}${draftStatusBadgeHtml(node)}</div>
      ${node.description ? `<p class="xtform-description">${escapeHtml(node.description)}</p>` : ''}
      <div class="xtform-tab-content">
        ${childrenHtml}
      </div>
    </div>
  `;
}
