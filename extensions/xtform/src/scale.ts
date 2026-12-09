/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Component size presets selectable via the `xtform.scale` setting. */
export type XtformScale = 'compact' | 'default' | 'comfortable';

const SCALES: readonly XtformScale[] = ['compact', 'default', 'comfortable'];

/**
 * Validates a raw `xtform.scale` setting value, falling back to `default`
 * for anything that is not a known preset.
 */
export function normalizeScale(value: unknown): XtformScale {
  return SCALES.find(scale => scale === value) ?? 'default';
}
