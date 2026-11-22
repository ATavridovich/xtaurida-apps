/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Component catalog: the data-driven reference of every component the xtform
 * Viewer can place on a form (type, palette category, default values, editable
 * properties). Nothing here knows about `vscode`, so it is shared by the
 * extension host, the webview and the unit tests.
 */

/** How much of a component definition an API call returns. */
export type ComponentDetail = 'summary' | 'standard' | 'full';

/** How a property is edited in the Property Editor. */
export type PropertyEditorKind = 'text' | 'textarea' | 'options';

/** Describes one editable property of a component, beyond label/description. */
export interface ComponentPropertyDefinition {
	/** Key of the property on the node (e.g. `options`). */
	key: string;
	/** Title shown above the editor. */
	label: string;
	/** Editor used to change the value. */
	editor: PropertyEditorKind;
	/** Explains the property to humans and AI agents. */
	description?: string;
}

/** A palette tab; components reference it by `id`. */
export interface ComponentCategory {
	id: string;
	label: string;
}

/**
 * A node template used when a component is added to a form. String values
 * equal to `$today` are replaced with the current date (`YYYY-MM-DD`), and
 * child nodes in `items` receive generated uuids.
 */
export type NodeTemplate = Record<string, unknown>;

/** A full component definition. */
export interface ComponentDefinition {
	/** Component type as written in `.xtform` files (e.g. `Select`). */
	type: string;
	/** Id of the palette category. */
	category: string;
	/** Palette label. */
	label: string;
	/** Palette icon. */
	icon: string;
	/** Short description, also used as the palette tooltip. */
	description: string;
	/** Whether the component can hold child components. */
	container: boolean;
	/** Kind of value the component stores: `none` for layout components. */
	valueType: 'string' | 'number' | 'boolean' | 'array' | 'none';
	/** Template of a newly created node. */
	defaults: NodeTemplate;
	/** Type-specific editable properties. */
	properties: ComponentPropertyDefinition[];
}

/**
 * A partial definition from an registration from another
 * extension. `disabled: true` removes the component.
 */
export type ComponentOverride = Partial<Omit<ComponentDefinition, 'type'>> & {
	type: string;
	disabled?: boolean;
};

/** Raw catalog file shape. */
export interface CatalogFile {
	version: number;
	categories?: ComponentCategory[];
	/** Properties every component has (label, description). */
	commonProperties?: ComponentPropertyDefinition[];
	components: ComponentOverride[];
}

/** The resolved catalog. */
export interface CatalogSnapshot {
	categories: ComponentCategory[];
	commonProperties: ComponentPropertyDefinition[];
	components: ComponentDefinition[];
}

/** Result of parsing a catalog file: the usable parts plus what was dropped. */
export interface ParsedCatalogFile {
	categories: ComponentCategory[];
	commonProperties: ComponentPropertyDefinition[];
	components: ComponentOverride[];
	errors: string[];
}

/** What the API returns for a component, depending on the detail level. */
export interface ComponentInfo {
	type: string;
	category: string;
	label: string;
	description: string;
	icon?: string;
	container?: boolean;
	valueType?: ComponentDefinition['valueType'];
	properties?: ComponentPropertyDefinition[];
	defaults?: NodeTemplate;
}

const EDITOR_KINDS: readonly PropertyEditorKind[] = ['text', 'textarea', 'options'];
const VALUE_TYPES: readonly ComponentDefinition['valueType'][] = ['string', 'number', 'boolean', 'array', 'none'];

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseProperty(value: unknown): ComponentPropertyDefinition | undefined {
	if (!isRecord(value) || typeof value.key !== 'string' || typeof value.label !== 'string'
		|| !EDITOR_KINDS.includes(value.editor as PropertyEditorKind)) {
		return undefined;
	}
	const property: ComponentPropertyDefinition = { key: value.key, label: value.label, editor: value.editor as PropertyEditorKind };
	if (typeof value.description === 'string') {
		property.description = value.description;
	}
	return property;
}

function parsePropertyList(value: unknown, context: string, errors: string[]): ComponentPropertyDefinition[] {
	if (!Array.isArray(value)) {
		errors.push(`${context}: "properties" must be an array`);
		return [];
	}
	const result: ComponentPropertyDefinition[] = [];
	for (const entry of value) {
		const property = parseProperty(entry);
		if (property) {
			result.push(property);
		} else {
			errors.push(`${context}: invalid property ${JSON.stringify(entry)}`);
		}
	}
	return result;
}

function parseOverride(value: unknown, index: number, errors: string[]): ComponentOverride | undefined {
	if (!isRecord(value) || typeof value.type !== 'string' || value.type.length === 0) {
		errors.push(`components[${index}]: "type" is required`);
		return undefined;
	}
	const context = `components[${index}] (${value.type})`;
	const result: ComponentOverride = { type: value.type };
	for (const key of ['category', 'label', 'icon', 'description'] as const) {
		if (value[key] !== undefined) {
			if (typeof value[key] === 'string') {
				result[key] = value[key] as string;
			} else {
				errors.push(`${context}: "${key}" must be a string`);
			}
		}
	}
	for (const key of ['container', 'disabled'] as const) {
		if (value[key] !== undefined) {
			if (typeof value[key] === 'boolean') {
				result[key] = value[key] as boolean;
			} else {
				errors.push(`${context}: "${key}" must be a boolean`);
			}
		}
	}
	if (value.valueType !== undefined) {
		if (VALUE_TYPES.includes(value.valueType as ComponentDefinition['valueType'])) {
			result.valueType = value.valueType as ComponentDefinition['valueType'];
		} else {
			errors.push(`${context}: "valueType" must be one of ${VALUE_TYPES.join(', ')}`);
		}
	}
	if (value.defaults !== undefined) {
		if (isRecord(value.defaults)) {
			result.defaults = value.defaults;
		} else {
			errors.push(`${context}: "defaults" must be an object`);
		}
	}
	if (value.properties !== undefined) {
		result.properties = parsePropertyList(value.properties, context, errors);
	}
	return result;
}

/**
 * Validates untrusted catalog JSON. Malformed entries are dropped and
 * reported in `errors`, so one bad entry never hides the rest.
 */
export function parseCatalogFile(raw: unknown): ParsedCatalogFile {
	const errors: string[] = [];
	const result: ParsedCatalogFile = { categories: [], commonProperties: [], components: [], errors };
	if (!isRecord(raw)) {
		errors.push('catalog must be a JSON object');
		return result;
	}
	if (raw.categories !== undefined) {
		if (Array.isArray(raw.categories)) {
			for (const entry of raw.categories) {
				if (isRecord(entry) && typeof entry.id === 'string' && typeof entry.label === 'string') {
					result.categories.push({ id: entry.id, label: entry.label });
				} else {
					errors.push(`invalid category ${JSON.stringify(entry)}`);
				}
			}
		} else {
			errors.push('"categories" must be an array');
		}
	}
	if (raw.commonProperties !== undefined) {
		result.commonProperties = parsePropertyList(raw.commonProperties, 'commonProperties', errors);
	}
	if (Array.isArray(raw.components)) {
		raw.components.forEach((entry, index) => {
			const override = parseOverride(entry, index, errors);
			if (override) {
				result.components.push(override);
			}
		});
	} else {
		errors.push('"components" must be an array');
	}
	return result;
}

/**
 * Applies overrides on top of a base component list, in order. An override
 * for a known `type` replaces the fields it names (`defaults` is merged key
 * by key, `properties` is replaced as a whole). An override for an unknown
 * `type` adds a component, provided it carries the fields a component needs.
 * `disabled: true` removes the component.
 */
export function mergeComponents(base: readonly ComponentDefinition[], overrides: readonly ComponentOverride[]): ComponentDefinition[] {
	const result = new Map<string, ComponentDefinition>(base.map(component => [component.type, component]));
	for (const override of overrides) {
		if (override.disabled) {
			result.delete(override.type);
			continue;
		}
		const existing = result.get(override.type);
		const { disabled: _disabled, ...fields } = override;
		if (existing) {
			result.set(override.type, { ...existing, ...fields, defaults: { ...existing.defaults, ...fields.defaults }, properties: fields.properties ?? existing.properties });
		} else if (typeof fields.category === 'string' && typeof fields.label === 'string') {
			result.set(override.type, {
				type: override.type,
				category: fields.category,
				label: fields.label,
				icon: fields.icon ?? '▫',
				description: fields.description ?? '',
				container: fields.container ?? false,
				valueType: fields.valueType ?? 'string',
				defaults: { label: fields.label, ...fields.defaults },
				properties: fields.properties ?? []
			});
		}
	}
	return [...result.values()];
}

/**
 * Merges category lists: later entries replace earlier ones with the same
 * `id`, new ids are appended.
 */
export function mergeCategories(base: readonly ComponentCategory[], additions: readonly ComponentCategory[]): ComponentCategory[] {
	const result = new Map<string, ComponentCategory>(base.map(category => [category.id, category]));
	for (const category of additions) {
		result.set(category.id, category);
	}
	return [...result.values()];
}

/**
 * Assembles the resolved catalog: the bundled file first, then each
 * registration (e.g. from another extension) applied in order on top.
 */
export function resolveSnapshot(
	bundled: Pick<ParsedCatalogFile, 'categories' | 'commonProperties' | 'components'> | undefined,
	registrations: Iterable<readonly ComponentOverride[]>
): CatalogSnapshot {
	const categories = bundled ? mergeCategories([], bundled.categories) : [];
	const commonProperties = bundled?.commonProperties ?? [];
	let components = bundled ? mergeComponents([], bundled.components) : [];
	for (const registration of registrations) {
		components = mergeComponents(components, registration);
	}
	return { categories, commonProperties, components };
}

/** Returns a component description at the requested level of detail. */
export function describeComponent(component: ComponentDefinition, detail: ComponentDetail): ComponentInfo {
	const summary: ComponentInfo = {
		type: component.type,
		category: component.category,
		label: component.label,
		description: component.description
	};
	if (detail === 'summary') {
		return summary;
	}
	const standard: ComponentInfo = {
		...summary,
		container: component.container,
		valueType: component.valueType,
		properties: component.properties.map(property => ({ ...property }))
	};
	if (detail === 'standard') {
		return standard;
	}
	return { ...standard, icon: component.icon, defaults: JSON.parse(JSON.stringify(component.defaults)) };
}

/** Selection criteria for `queryComponents`. */
export interface ComponentQuery {
	detail?: ComponentDetail;
	category?: string;
	types?: readonly string[];
}

/** Lists catalog components matching the query, in catalog order. */
export function queryComponents(snapshot: CatalogSnapshot, query: ComponentQuery = {}): ComponentInfo[] {
	return snapshot.components
		.filter(component => (query.category === undefined || component.category === query.category)
			&& (query.types === undefined || query.types.includes(component.type)))
		.map(component => describeComponent(component, query.detail ?? 'standard'));
}

/** Returns the properties editable in the Property Editor: common first. */
export function getEditableProperties(snapshot: CatalogSnapshot, type: string): ComponentPropertyDefinition[] {
	const component = snapshot.components.find(candidate => candidate.type === type);
	return [...snapshot.commonProperties, ...(component?.properties ?? [])];
}

function instantiate(value: unknown, today: string, generateUuid: () => string): unknown {
	if (value === '$today') {
		return today;
	}
	if (Array.isArray(value)) {
		return value.map(entry => instantiate(entry, today, generateUuid));
	}
	if (isRecord(value)) {
		const result: Record<string, unknown> = {};
		for (const [key, entry] of Object.entries(value)) {
			result[key] = instantiate(entry, today, generateUuid);
		}
		return result;
	}
	return value;
}

function assignChildUuids(items: unknown, generateUuid: () => string): void {
	if (!Array.isArray(items)) {
		return;
	}
	for (const item of items) {
		if (isRecord(item)) {
			item.uuid = typeof item.uuid === 'string' ? item.uuid : generateUuid();
			assignChildUuids(item.items, generateUuid);
		}
	}
}

/**
 * Creates the node for a newly added component from its catalog defaults.
 * `today` and `generateUuid` are injectable so the result is deterministic
 * in tests.
 */
export function createNodeFromDefinition(
	component: ComponentDefinition,
	uuid: string,
	generateUuid: () => string,
	today: string = new Date().toISOString().split('T')[0]
): Record<string, unknown> {
	const defaults = instantiate(component.defaults, today, generateUuid) as Record<string, unknown>;
	assignChildUuids(defaults.items, generateUuid);
	return { type: component.type, uuid, ...defaults };
}
