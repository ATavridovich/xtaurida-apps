/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as vscode from 'vscode';
import type { ApiComponentDefinition, ComponentCategory } from './components';

export type {
	ApiComponentDefinition,
	ApiValueType,
	ComponentAgentInfo,
	ComponentCategory,
	ComponentGroup
} from './components';

/**
 * Read-only access to the component catalog. The xtform app is the source of
 * truth: every component and category is returned, nothing is filtered.
 * Returned values are copies: mutating them does not affect the catalog.
 */
export interface ComponentApi {
	/** Fires after the catalog was reloaded. */
	readonly onDidChange: vscode.Event<void>;

	/**
	 * Lists every component (name, category, group, value type, guidance
	 * lines). Synchronous so that it can be called during extension
	 * activation; filtering is up to the caller.
	 */
	getComponents(): ApiComponentDefinition[];

	/** Lists the palette categories that components refer to by `category`. */
	getCategories(): ComponentCategory[];
}

/** The API object returned by the xtform extension's `activate`. */
export interface XtformApi {
	/** Bumped on breaking changes. */
	readonly apiVersion: 1;
	readonly components: ComponentApi;
}
