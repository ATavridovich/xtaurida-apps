/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import { parseNodeType } from '../components/nodeType';

suite('Node type', () => {
  test('splits at the first slash; malformed or non-string input is taken whole', () => {
    assert.deepStrictEqual(
      ['Table', 'Table/GanttTable', 'Table/Gantt/Wide', '/x', 'Table/', 42, undefined].map(parseNodeType),
      [
        { base: 'Table', view: undefined },
        { base: 'Table', view: 'GanttTable' },
        { base: 'Table', view: 'Gantt/Wide' },
        { base: '/x', view: undefined },
        { base: 'Table/', view: undefined },
        { base: '', view: undefined },
        { base: '', view: undefined }
      ]
    );
  });
});
