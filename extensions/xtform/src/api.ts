/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as vscode from 'vscode';
import type { ComponentCategory, ComponentInfo, ComponentOverride, ComponentQuery } from './components';

export type {
	ComponentCategory,
	ComponentDetail,
	ComponentInfo,
	ComponentOverride,
	ComponentPropertyDefinition,
	ComponentQuery
} from './components';

/**
 * Read access to the component registry, plus a way to contribute components.
 * Returned values are copies: mutating them does not affect the registry.
 */
export interface ComponentApi {
	/** Fires after the catalog changed (a catalog file was edited, or components were registered). */
	readonly onDidChange: vscode.Event<void>;

	/**
	 * Lists components. `detail` selects how much is returned per component:
	 * `summary` (type, category, label, description), `standard` (default;
	 * adds container, valueType and editable properties) or `full` (adds icon
	 * and the defaults of a new node).
	 */
	getComponents(query?: ComponentQuery): ComponentInfo[];

	/** Returns one component (`full` detail unless stated), or `undefined` for an unknown type. */
	getComponent(type: string, detail?: ComponentQuery['detail']): ComponentInfo | undefined;

	/** Lists the palette categories. */
	getCategories(): ComponentCategory[];

	/** Builds a node for `type` from its catalog defaults, or `undefined` for an unknown type. */
	createNode(type: string, uuid: string): Record<string, unknown> | undefined;

	/**
	 * Adds or overrides components until the returned disposable is disposed.
	 * Entries for an existing `type` override only the fields they name; new
	 * types need at least `category` and `label`. `disabled: true` hides a type.
	 */
	registerComponents(components: ComponentOverride[]): vscode.Disposable;
}

/** The API object returned by the xtform extension's `activate`. */
export interface XtformApi {
	/** Bumped on breaking changes. */
	readonly apiVersion: 1;
	readonly components: ComponentApi;
}
