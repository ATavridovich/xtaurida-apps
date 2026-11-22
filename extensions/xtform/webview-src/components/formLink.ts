import type { XtformNode } from '../types';
import { draftStatusBadgeHtml, draftStatusClass, escapeHtml } from '../htmlHelpers';

export function renderFormLink(node: XtformNode): string {
  const displayValue = node.value ? `Form: ${escapeHtml(String(node.value))}` : '';

  return `
    <div class="xtform-field xtform-formlink xtform-component${draftStatusClass(node)}" data-uuid="${node.uuid}">
      ${node.label ? `<label class="xtform-label">${escapeHtml(node.label)}${draftStatusBadgeHtml(node)}</label>` : ''}
      ${node.description ? `<p class="xtform-description">${escapeHtml(node.description)}</p>` : ''}
      <div class="xtform-formlink-container">
        <div class="xtform-formlink-value">${displayValue}</div>
        <div class="xtform-formlink-buttons">
          <button class="xtform-button xtform-formlink-select" data-uuid="${node.uuid}" data-action="select">Select</button>
          <button class="xtform-button xtform-formlink-create" data-uuid="${node.uuid}" data-action="create">Create</button>
        </div>
      </div>
    </div>
  `;
}
