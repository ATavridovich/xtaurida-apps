// Custom view "Table/Cards": rows of a Table drawn as cards.
// Spec: spec/custom-view-table-cards.md
xtform.registerView('Table/Cards', {
  render(node, helpers) {
    const esc = helpers.escapeHtml;
    const columns = node.items || [];
    const rows = Array.isArray(node.data) ? node.data : [];

    const editor = (column, row) => {
      const value = row.data ? row.data[column.uuid] : undefined;
      const attrs = `data-row-uuid="${esc(row.uuid)}" data-col-uuid="${esc(column.uuid)}"`;
      switch (column.type) {
        case 'Checkbox':
          return `<input type="checkbox" ${attrs} ${value === true ? 'checked' : ''}>`;
        case 'IntegerInput':
          return `<input type="number" step="1" ${attrs} value="${esc(String(value ?? 0))}">`;
        case 'DecimalInput':
          return `<input type="number" step="0.01" ${attrs} value="${esc(String(value ?? 0))}">`;
        case 'DatePicker':
          return `<input type="date" ${attrs} value="${esc(String(value ?? ''))}">`;
        case 'TimePicker':
          return `<input type="time" ${attrs} value="${esc(String(value ?? ''))}">`;
        case 'Select':
        case 'RadioGroup': {
          const options = String(column.options ?? '').split('\n').filter(option => option.length > 0);
          return `<select ${attrs}>${options.map(option =>
            `<option value="${esc(option)}" ${value === option ? 'selected' : ''}>${esc(option)}</option>`).join('')}</select>`;
        }
        default:
          return `<input type="text" ${attrs} value="${esc(String(value ?? ''))}">`;
      }
    };

    const cards = rows.map(row => {
      const [titleColumn, ...rest] = columns;
      return `
        <div class="xtc-card" data-row-uuid="${esc(row.uuid)}">
          <button class="xtc-delete" data-row-uuid="${esc(row.uuid)}" title="Delete card">✕</button>
          ${titleColumn ? `<div class="xtc-title">${editor(titleColumn, row)}</div>` : ''}
          ${rest.map(column => `<div class="xtc-row"><label>${esc(column.label || column.type)}</label>${editor(column, row)}</div>`).join('')}
        </div>`;
    }).join('');

    return `
      <div class="xtc-header"><strong>${esc(node.label || '')}</strong></div>
      ${rows.length ? `<div class="xtc-grid">${cards}</div>` : '<div class="xtc-empty">No cards yet</div>'}
      <button class="xtc-add">+ Add Card</button>`;
  },

  mount(element, node, host) {
    element.querySelector('.xtc-add')?.addEventListener('click', event => {
      event.stopPropagation();
      host.addTableRow(node.uuid);
    });
    element.querySelectorAll('.xtc-delete').forEach(button => {
      button.addEventListener('click', event => {
        event.stopPropagation();
        host.deleteTableRow(node.uuid, button.getAttribute('data-row-uuid'));
      });
    });
    element.querySelectorAll('[data-col-uuid]').forEach(input => {
      const send = value => host.updateTableCell(
        node.uuid, input.getAttribute('data-row-uuid'), input.getAttribute('data-col-uuid'), value);
      if (input.type === 'checkbox') {
        input.addEventListener('change', () => send(input.checked));
      } else if (input.type === 'number') {
        input.addEventListener('input', () => {
          if (!isNaN(input.valueAsNumber)) {
            send(input.valueAsNumber);
          }
        });
      } else {
        input.addEventListener('input', () => send(input.value));
      }
    });
  }
});
