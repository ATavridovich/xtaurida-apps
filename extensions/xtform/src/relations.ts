/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Relations: links from an item to other forms, form components, files and
 * so on, stored on the item as `relations: [{ to: <uuid>, type: <name> }]`.
 * Nothing here knows about `vscode`, so the extension host, the webview and
 * the unit tests share it.
 */

/** One entry of an item's `relations` array. */
export interface Relation {
	/** Identifier of the target, resolved through the ASM database. */
	to: string;
	/** Kind of relation, e.g. `appliesTo`. */
	type: string;
}

/** Where a relation leads. */
export interface RelationTarget {
	/** `xtform`: a form (and maybe one of its components); `file`: any other file. */
	kind: 'xtform' | 'file';
	/** Absolute path of the file. */
	path: string;
	/** Human readable name of the target. */
	label: string;
	/** Component to select after opening a form; absent when the target is the whole form or file. */
	componentUuid?: string;
}

/** Finds the target for an identifier; implemented over the ASM database and by tests. */
export interface RelationLookup {
	find(uuid: string): RelationTarget | undefined;
}

/** A relation together with its resolved target, if any. */
export interface ResolvedRelation extends Relation {
	target: RelationTarget | undefined;
}

/** Anything that can carry relations and children, i.e. the form root and every item. */
export interface RelationHolder {
	uuid: string;
	relations?: unknown;
	items?: RelationHolder[];
}

/**
 * Reads a raw `relations` value: keeps entries that have a non-empty string
 * `to`; a missing or non-string `type` becomes an empty string.
 */
export function parseRelations(value: unknown): Relation[] {
	if (!Array.isArray(value)) {
		return [];
	}
	const relations: Relation[] = [];
	for (const entry of value) {
		if (typeof entry === 'object' && entry !== null) {
			const { to, type } = entry as { to?: unknown; type?: unknown };
			if (typeof to === 'string' && to.length > 0) {
				relations.push({ to, type: typeof type === 'string' ? type : '' });
			}
		}
	}
	return relations;
}

/** Collects the relations of the root and of every item below it, keyed by item uuid; items without relations are left out. */
export function collectRelations(root: RelationHolder): Record<string, Relation[]> {
	const result: Record<string, Relation[]> = {};
	const visit = (holder: RelationHolder): void => {
		const relations = parseRelations(holder.relations);
		if (relations.length > 0) {
			result[holder.uuid] = relations;
		}
		holder.items?.forEach(visit);
	};
	visit(root);
	return result;
}

/** Resolves every relation through `lookup`; unresolved ones keep `target: undefined`. */
export function resolveRelations(relations: readonly Relation[], lookup: RelationLookup): ResolvedRelation[] {
	return relations.map(relation => ({ ...relation, target: lookup.find(relation.to) }));
}
