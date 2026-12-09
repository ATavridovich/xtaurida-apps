/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import { normalizeScale } from '../scale';

suite('Scale', () => {
  test('normalizeScale keeps known presets and falls back to default otherwise', () => {
    assert.deepStrictEqual(
      ['compact', 'default', 'comfortable', 'huge', '', undefined, null, 3].map(normalizeScale),
      ['compact', 'default', 'comfortable', 'default', 'default', 'default', 'default', 'default']
    );
  });
});
