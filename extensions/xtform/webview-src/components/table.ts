import type { XtformNode, XtformTableRow } from '../types';
import { draftStatusBadgeHtml, draftStatusClass, escapeHtml } from '../htmlHelpers';
import { parseOptions } from '../../src/parsers/options';

// Renders the editable control for one Table cell, matching the column's
// component type. Falls back to a plain text input for any unrecognized
// (or default TextInput) column type.
function renderCellInput(column: XtformNode, row: XtformTableRow): string {
  const value = row.data ? row.data[column.uuid] : undefined;
  const commonAttrs = `class="xtform-cell-input" data-row-uuid="${row.uuid}" data-col-uuid="${column.uuid}"`;

  switch (column.type) {
    case 'IntegerInput':
      return `<input type="number" step="1" ${commonAttrs} value="${value ?? 0}" />`;
    case 'DecimalInput':
      return `<input type="number" step="0.01" ${commonAttrs} value="${value ?? 0}" />`;
    case 'Checkbox':
      return `<input type="checkbox" class="xtform-cell-checkbox" data-row-uuid="${row.uuid}" data-col-uuid="${column.uuid}" ${value === true ? 'checked' : ''} />`;
    case 'DatePicker':
      return `<input type="date" ${commonAttrs} value="${escapeHtml(String(value ?? ''))}" />`;
    case 'TimePicker':
      return `<input type="time" ${commonAttrs} value="${escapeHtml(String(value ?? ''))}" />`;
    case 'Select':
    case 'RadioGroup': {
      const options = parseOptions(column.options);
      const optionsHtml = options.map(opt =>
        `<option value="${escapeHtml(opt)}" ${value === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>`
      ).join('');
      return `<select ${commonAttrs}>${optionsHtml}</select>`;
    }
    case 'TextArea':
      return `<textarea class="xtform-cell-input xtform-cell-textarea" data-row-uuid="${row.uuid}" data-col-uuid="${column.uuid}">${escapeHtml(String(value ?? ''))}</textarea>`;
    case 'TextInput':
    default:
      return `<input type="text" ${commonAttrs} value="${escapeHtml(String(value ?? ''))}" />`;
  }
}

export function renderTable(node: XtformNode): string {
  const columns = node.items || [];
  const rows: XtformTableRow[] = Array.isArray(node.data) ? node.data : [];

  const headerHtml = columns.map(col => `
    <th class="xtform-table-col-header xtform-component" data-uuid="${col.uuid}">${escapeHtml(col.label || col.type)}</th>
  `).join('');

  const rowsHtml = rows.map(row => `
    <tr data-row-uuid="${row.uuid}">
      ${columns.map(col => `<td>${renderCellInput(col, row)}</td>`).join('')}
      <td class="xtform-table-row-actions">
        <button class="xtform-table-row-delete" data-row-uuid="${row.uuid}" title="Delete row">✕</button>
      </td>
    </tr>
  `).join('');

  const emptyRowHtml = `<tr class="xtform-table-empty-row"><td colspan="${columns.length + 1}">No rows yet</td></tr>`;

  return `
    <div class="xtform-field xtform-table xtform-component${draftStatusClass(node)}" data-uuid="${node.uuid}">
      ${node.label ? `<label class="xtform-label">${escapeHtml(node.label)}${draftStatusBadgeHtml(node)}</label>` : ''}
      ${node.description ? `<p class="xtform-description">${escapeHtml(node.description)}</p>` : ''}
      <table class="xtform-table-grid" data-table-uuid="${node.uuid}">
        <thead>
          <tr>
            ${headerHtml}
            <th></th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml || emptyRowHtml}
        </tbody>
      </table>
      <button class="xtform-table-add-row" data-table-uuid="${node.uuid}">+ Add Row</button>
    </div>
  `;
}
