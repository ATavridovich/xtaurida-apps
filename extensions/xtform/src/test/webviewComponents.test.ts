import * as assert from 'assert';
import { draftStatusBadgeHtml, draftStatusClass, escapeHtml } from '../../webview-src/htmlHelpers';
import { registerRenderer, renderNode } from '../../webview-src/components/registry';
import '../../webview-src/components';
import { XtformNode } from '../../webview-src/types';

function node(partial: Partial<XtformNode> & { type: string }): XtformNode {
  return { uuid: 'u1', ...partial };
}

suite('Webview html helpers', () => {
  test('escapeHtml escapes markup and quotes', () => {
    assert.strictEqual(escapeHtml('<a href="x">&</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
  });

  test('draft status class and badge follow changes.status', () => {
    const modified = node({ type: 'TextInput', changes: { status: 'modified' } });
    assert.deepStrictEqual(
      {
        none: [draftStatusClass(node({ type: 'TextInput' })), draftStatusBadgeHtml(node({ type: 'TextInput' }))],
        modifiedClass: draftStatusClass(modified),
        badge: draftStatusBadgeHtml(modified)
      },
      {
        none: ['', ''],
        modifiedClass: ' xtform-draft-modified',
        badge: ' <button type="button" class="xtform-status-badge xtform-status-badge-modified" data-uuid="u1" title="Modified">M</button>'
      }
    );
  });
});

suite('Webview component registry', () => {
  test('renders an unknown type with a placeholder', () => {
    assert.match(renderNode(node({ type: 'Nope' })), /Unknown component type: Nope/);
  });

  test('registerRenderer adds a renderer and a later call replaces it', () => {
    registerRenderer('Custom', n => `<i>${n.uuid}</i>`);
    const first = renderNode(node({ type: 'Custom' }));
    registerRenderer('Custom', () => 'second');
    assert.deepStrictEqual([first, renderNode(node({ type: 'Custom' }))], ['<i>u1</i>', 'second']);
  });

  test('every built-in type is registered', () => {
    const types = ['TextInput', 'TextArea', 'IntegerInput', 'DecimalInput', 'Checkbox', 'DatePicker', 'TimePicker',
      'Select', 'RadioGroup', 'Section', 'CollapsibleSection', 'Tab', 'FormLink', 'Table'];
    assert.deepStrictEqual(types.filter(type => renderNode(node({ type })).includes('Unknown component type')), []);
  });

  test('escapes values and renders select options', () => {
    const html = renderNode(node({ type: 'Select', options: 'A\nB\n', value: 'B', label: '<x>' }));
    assert.deepStrictEqual(
      { label: html.includes('&lt;x&gt;'), selected: /<option value="B" selected>/.test(html) },
      { label: true, selected: true }
    );
  });

  test('containers render their children through the registry', () => {
    const html = renderNode(node({ type: 'Section', label: 'S', items: [node({ type: 'TextInput', uuid: 'child', label: 'T' })] }));
    assert.match(html, /data-uuid="child"/);
  });

  test('table renders rows and an empty placeholder', () => {
    const column = node({ type: 'TextInput', uuid: 'c1', label: 'Name' });
    const empty = renderNode(node({ type: 'Table', items: [column] }));
    const filled = renderNode(node({ type: 'Table', items: [column], data: [{ uuid: 'r1', data: { c1: 'x' } }] }));
    assert.deepStrictEqual(
      { empty: empty.includes('No rows yet'), filled: filled.includes('data-row-uuid="r1"') && filled.includes('value="x"') },
      { empty: true, filled: true }
    );
  });
});
