/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import { ViewFileSource, readViewFiles, selectViewFiles } from '../viewFiles';

suite('View files', () => {
  const entries: Record<string, string> = { 'b.js': 'B', 'a.css': 'A', 'notes.md': 'N', 'c.JS': 'C' };
  const source: ViewFileSource = {
    list: async () => Object.keys(entries),
    read: async name => {
      if (name === 'c.JS') {
        throw new Error('denied');
      }
      return entries[name];
    }
  };

  test('selectViewFiles keeps only sorted .js and .css names', () => {
    assert.deepStrictEqual(selectViewFiles(['b.js', 'a.css', 'notes.md', 'c.JS']), ['a.css', 'b.js', 'c.JS']);
  });

  test('readViewFiles reads selected files and reports unreadable ones', async () => {
    const errors: string[] = [];
    const files = await readViewFiles(source, true, (file, error) => errors.push(`${file}: ${(error as Error).message}`));
    assert.deepStrictEqual({ files, errors }, {
      files: [{ file: 'a.css', content: 'A' }, { file: 'b.js', content: 'B' }],
      errors: ['c.JS: denied']
    });
  });

  test('readViewFiles reads nothing in an untrusted workspace', async () => {
    assert.deepStrictEqual(await readViewFiles(source, false, () => { }), []);
  });
});
