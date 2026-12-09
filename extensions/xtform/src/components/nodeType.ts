/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** A node `type` split into its base component and optional custom view. */
export interface ParsedNodeType {
	/** Standard component that owns the data model (e.g. `Table`). */
	base: string;
	/** Custom view name after the first slash (e.g. `GanttTable`), if any. */
	view: string | undefined;
}

/**
 * Splits a node `type` such as `Table/GanttTable` into the base component
 * (`Table`) and the custom view (`GanttTable`). Only the first slash
 * separates the two; a type without a slash, or with an empty part on either
 * side of it (`/x`, `Table/`), is taken whole as the base. Non-string input yields an empty base.
 */
export function parseNodeType(type: unknown): ParsedNodeType {
	if (typeof type !== 'string') {
		return { base: '', view: undefined };
	}
	const slash = type.indexOf('/');
	if (slash <= 0 || slash === type.length - 1) {
		return { base: type, view: undefined };
	}
	return { base: type.slice(0, slash), view: type.slice(slash + 1) };
}
