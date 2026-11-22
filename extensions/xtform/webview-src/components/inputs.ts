import type { XtformNode } from '../types';
import { draftStatusBadgeHtml, draftStatusClass, escapeHtml } from '../htmlHelpers';
import { parseOptions } from '../../src/parsers/options';

export function renderTextInput(node: XtformNode): string {
  return `
    <div class="xtform-field xtform-component${draftStatusClass(node)}" data-uuid="${node.uuid}">
      ${node.label ? `<label class="xtform-label">${escapeHtml(node.label)}${draftStatusBadgeHtml(node)}</label>` : ''}
      ${node.description ? `<p class="xtform-description">${escapeHtml(node.description)}</p>` : ''}
      <input
        type="text"
        class="xtform-input"
        data-uuid="${node.uuid}"
        value="${escapeHtml(String(node.value || ''))}"
      />
    </div>
  `;
}

export function renderTextArea(node: XtformNode): string {
  return `
    <div class="xtform-field xtform-component${draftStatusClass(node)}" data-uuid="${node.uuid}">
      ${node.label ? `<label class="xtform-label">${escapeHtml(node.label)}${draftStatusBadgeHtml(node)}</label>` : ''}
      ${node.description ? `<p class="xtform-description">${escapeHtml(node.description)}</p>` : ''}
      <textarea
        class="xtform-textarea"
        data-uuid="${node.uuid}"
      >${escapeHtml(String(node.value || ''))}</textarea>
    </div>
  `;
}

export function renderIntegerInput(node: XtformNode): string {
  return `
    <div class="xtform-field xtform-component${draftStatusClass(node)}" data-uuid="${node.uuid}">
      ${node.label ? `<label class="xtform-label">${escapeHtml(node.label)}${draftStatusBadgeHtml(node)}</label>` : ''}
      ${node.description ? `<p class="xtform-description">${escapeHtml(node.description)}</p>` : ''}
      <input
        type="number"
        step="1"
        class="xtform-input"
        data-uuid="${node.uuid}"
        value="${node.value || 0}"
      />
    </div>
  `;
}

export function renderDecimalInput(node: XtformNode): string {
  return `
    <div class="xtform-field xtform-component${draftStatusClass(node)}" data-uuid="${node.uuid}">
      ${node.label ? `<label class="xtform-label">${escapeHtml(node.label)}${draftStatusBadgeHtml(node)}</label>` : ''}
      ${node.description ? `<p class="xtform-description">${escapeHtml(node.description)}</p>` : ''}
      <input
        type="number"
        step="0.01"
        class="xtform-input"
        data-uuid="${node.uuid}"
        value="${node.value || 0.0}"
      />
    </div>
  `;
}

export function renderCheckbox(node: XtformNode): string {
  const checked = node.value === true ? 'checked' : '';
  return `
    <div class="xtform-field xtform-component${draftStatusClass(node)}" data-uuid="${node.uuid}">
      ${node.description ? `<p class="xtform-description">${escapeHtml(node.description)}</p>` : ''}
      <label class="xtform-checkbox-label">
        <input
          type="checkbox"
          class="xtform-checkbox"
          data-uuid="${node.uuid}"
          ${checked}
        />
        ${node.label ? escapeHtml(node.label) : 'Checkbox'}${draftStatusBadgeHtml(node)}
      </label>
    </div>
  `;
}

export function renderDatePicker(node: XtformNode): string {
  return `
    <div class="xtform-field xtform-component${draftStatusClass(node)}" data-uuid="${node.uuid}">
      ${node.label ? `<label class="xtform-label">${escapeHtml(node.label)}${draftStatusBadgeHtml(node)}</label>` : ''}
      ${node.description ? `<p class="xtform-description">${escapeHtml(node.description)}</p>` : ''}
      <input
        type="date"
        class="xtform-input"
        data-uuid="${node.uuid}"
        value="${node.value || ''}"
      />
    </div>
  `;
}

export function renderTimePicker(node: XtformNode): string {
  return `
    <div class="xtform-field xtform-component${draftStatusClass(node)}" data-uuid="${node.uuid}">
      ${node.label ? `<label class="xtform-label">${escapeHtml(node.label)}${draftStatusBadgeHtml(node)}</label>` : ''}
      ${node.description ? `<p class="xtform-description">${escapeHtml(node.description)}</p>` : ''}
      <input
        type="time"
        class="xtform-input"
        data-uuid="${node.uuid}"
        value="${node.value || '12:00'}"
      />
    </div>
  `;
}

export function renderSelect(node: XtformNode): string {
  const options = parseOptions(node.options);
  const optionsHtml = options.map(opt =>
    `<option value="${escapeHtml(opt)}" ${node.value === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>`
  ).join('');

  return `
    <div class="xtform-field xtform-component${draftStatusClass(node)}" data-uuid="${node.uuid}">
      ${node.label ? `<label class="xtform-label">${escapeHtml(node.label)}${draftStatusBadgeHtml(node)}</label>` : ''}
      ${node.description ? `<p class="xtform-description">${escapeHtml(node.description)}</p>` : ''}
      <select class="xtform-select" data-uuid="${node.uuid}">
        ${optionsHtml}
      </select>
    </div>
  `;
}

export function renderRadioGroup(node: XtformNode): string {
  const options = parseOptions(node.options);
  const optionsHtml = options.map((opt, idx) => {
    const radioId = `${node.uuid}-${idx}`;
    return `
      <label class="xtform-radio-label">
        <input
          type="radio"
          class="xtform-radio"
          name="${node.uuid}"
          data-uuid="${node.uuid}"
          value="${escapeHtml(opt)}"
          ${node.value === opt ? 'checked' : ''}
        />
        ${escapeHtml(opt)}
      </label>
    `;
  }).join('');

  return `
    <div class="xtform-field xtform-component${draftStatusClass(node)}" data-uuid="${node.uuid}">
      ${node.label ? `<label class="xtform-label">${escapeHtml(node.label)}${draftStatusBadgeHtml(node)}</label>` : ''}
      ${node.description ? `<p class="xtform-description">${escapeHtml(node.description)}</p>` : ''}
      <div class="xtform-radio-group">
        ${optionsHtml}
      </div>
    </div>
  `;
}
