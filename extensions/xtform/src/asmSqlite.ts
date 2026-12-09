/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AsmDatabase } from './asmLookup';

/**
 * Opens the ASM database read-only with the SQLite module built into the
 * extension host's Node.js. It is loaded lazily so that a runtime without it
 * only loses relations instead of failing activation.
 */
export function openAsmDatabase(file: string): AsmDatabase {
	const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
	return new DatabaseSync(file, { readOnly: true }) as unknown as AsmDatabase;
}
