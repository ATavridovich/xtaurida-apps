/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { parseXtformDocument } from '../parsers/yamlParser';
import { CustomView, registerView, renderNode, unregisterViewsFromFile } from '../../webview-src/components/registry';
import '../../webview-src/components';

// Exercises the sample from spec/custom-view-table-cards.md exactly as the webview does:
// the script is evaluated with a global `xtform` that registers into the real registry.
suite('Custom view example: Table/Cards', () => {
  const exampleDir = path.resolve(__dirname, '..', '..', '..', '..', '..', 'examples', 'custom-views');
  const script = fs.readFileSync(path.join(exampleDir, '.xtform', 'views', 'TableCards.js'), 'utf8');
  const doc = parseXtformDocument(fs.readFileSync(path.join(exampleDir, 'tasks.xtform'), 'utf8'));

  setup(() => {
    new Function('xtform', script)({ registerView: (type: string, view: CustomView) => registerView(type, view, 'TableCards.js') });
  });
  teardown(() => unregisterViewsFromFile('TableCards.js'));

  test('renders rows as cards with editors per column type; an unknown view falls back to Table', () => {
    const [cards, plain] = doc.items!.map(renderNode);
    const count = (html: string, pattern: RegExp) => (html.match(pattern) ?? []).length;
    assert.deepStrictEqual(
      {
        wrapped: cards.startsWith('<div class="xtform-component xtform-custom-view"'),
        cards: count(cards, /class="xtc-card"/g),
        editors: [count(cards, /type="checkbox"/g), count(cards, /type="number"/g), count(cards, /type="date"/g), count(cards, /<select/g)],
        firstTitle: /xtc-title"><input type="text"[^>]*value="Write spec"/.test(cards),
        plainIsTable: plain.includes('xtform-table-grid') && !plain.includes('xtform-custom-view')
      },
      { wrapped: true, cards: 3, editors: [3, 3, 3, 3], firstTitle: true, plainIsTable: true }
    );
  });

  test('the same table without the view script renders as a plain Table', () => {
    unregisterViewsFromFile('TableCards.js');
    assert.ok(renderNode(doc.items![0]).includes('xtform-table-grid'));
  });
});
