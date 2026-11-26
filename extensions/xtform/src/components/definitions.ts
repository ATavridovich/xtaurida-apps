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

/** Group of a component in the AI catalog (`@group:scalar` and so on). */
export type ComponentGroup = 'scalar' | 'structured' | 'layout';

/** Kind of value a component stores, as reported to AI agents. */
export type ApiValueType = 'string' | 'integer' | 'number' | 'boolean' | 'date' | 'time';

/**
 * Metadata that describes a component to AI agents. Every field is optional:
 * what is missing is derived from the rest of the definition (see
 * `toApiDefinition`).
 */
export interface ComponentAgentInfo {
	/** Group used for `@group:` filtering. */
	group?: ComponentGroup;
	/** Base type shown next to the name, e.g. `string` in `TextInput (string)`. */
	base?: string;
	/** Type of the stored value; `null` when the component has no value. */
	value?: ApiValueType | null;
	/** Whether `items` holds child components. */
	container?: boolean;
	/** Whether `items` are columns (Table). */
	columns?: boolean;
	/** Whether the component requires the `options` field. */
	needsOptions?: boolean;
	/** Usage guidance for the model, one entry per line. */
	description?: string[];
}

/** What `ComponentApi.getComponents` returns for every component. */
export interface ApiComponentDefinition {
	/** Component type as written in `.xtform` files. */
	name: string;
	/** Palette category id (see `ComponentApi.getCategories`). */
	category: string;
	group: ComponentGroup;
	base?: string;
	value: ApiValueType | null;
	container: boolean;
	columns: boolean;
	needsOptions: boolean;
	description: string[];
}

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
	/** How the component is described to AI agents; derived when absent. */
	agent?: ComponentAgentInfo;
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

const EDITOR_KINDS: readonly PropertyEditorKind[] = ['text', 'textarea', 'options'];
const VALUE_TYPES: readonly ComponentDefinition['valueType'][] = ['string', 'number', 'boolean', 'array', 'none'];
const AGENT_GROUPS: readonly ComponentGroup[] = ['scalar', 'structured', 'layout'];
const API_VALUE_TYPES: readonly ApiValueType[] = ['string', 'integer', 'number', 'boolean', 'date', 'time'];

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

function parseAgentInfo(value: unknown, context: string, errors: string[]): ComponentAgentInfo | undefined {
	if (!isRecord(value)) {
		errors.push(`${context}: "agent" must be an object`);
		return undefined;
	}
	const result: ComponentAgentInfo = {};
	if (value.group !== undefined) {
		if (AGENT_GROUPS.includes(value.group as ComponentGroup)) {
			result.group = value.group as ComponentGroup;
		} else {
			errors.push(`${context}: "agent.group" must be one of ${AGENT_GROUPS.join(', ')}`);
		}
	}
	if (value.value !== undefined) {
		if (value.value === null || API_VALUE_TYPES.includes(value.value as ApiValueType)) {
			result.value = value.value as ApiValueType | null;
		} else {
			errors.push(`${context}: "agent.value" must be null or one of ${API_VALUE_TYPES.join(', ')}`);
		}
	}
	if (value.base !== undefined) {
		if (typeof value.base === 'string') {
			result.base = value.base;
		} else {
			errors.push(`${context}: "agent.base" must be a string`);
		}
	}
	for (const key of ['container', 'columns', 'needsOptions'] as const) {
		if (value[key] !== undefined) {
			if (typeof value[key] === 'boolean') {
				result[key] = value[key] as boolean;
			} else {
				errors.push(`${context}: "agent.${key}" must be a boolean`);
			}
		}
	}
	if (value.description !== undefined) {
		if (Array.isArray(value.description) && value.description.every(line => typeof line === 'string')) {
			result.description = [...value.description as string[]];
		} else {
			errors.push(`${context}: "agent.description" must be an array of strings`);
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
	if (value.agent !== undefined) {
		const agent = parseAgentInfo(value.agent, context, errors);
		if (agent) {
			result.agent = agent;
		}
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
				properties: fields.properties ?? [],
				...(fields.agent ? { agent: fields.agent } : {})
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

/**
 * Describes a component the way AI agents consume it. Missing `agent` fields
 * are derived: tables are `structured`, other containers `layout`, the rest
 * `scalar`; `value` follows `valueType` (arrays and layouts have none); the
 * palette description becomes the single description line.
 */
export function toApiDefinition(component: ComponentDefinition): ApiComponentDefinition {
	const agent = component.agent ?? {};
	const group: ComponentGroup = agent.group ?? (component.valueType === 'array' ? 'structured' : component.container ? 'layout' : 'scalar');
	const derivedValue = component.valueType === 'array' || component.valueType === 'none' ? null : component.valueType;
	const result: ApiComponentDefinition = {
		name: component.type,
		category: component.category,
		group,
		value: agent.value !== undefined ? agent.value : derivedValue,
		container: agent.container ?? (component.container && group !== 'structured'),
		columns: agent.columns ?? false,
		needsOptions: agent.needsOptions ?? component.properties.some(property => property.key === 'options'),
		description: agent.description ? [...agent.description] : [component.description]
	};
	if (agent.base !== undefined) {
		result.base = agent.base;
	}
	return result;
}

/** Lists the catalog for AI agents, in catalog order. */
export function listApiDefinitions(snapshot: CatalogSnapshot): ApiComponentDefinition[] {
	return snapshot.components.map(toApiDefinition);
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
