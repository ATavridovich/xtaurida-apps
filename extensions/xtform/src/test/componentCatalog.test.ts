/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import {
	CatalogSnapshot,
	ComponentDefinition,
	createNodeFromDefinition,
	describeComponent,
	getEditableProperties,
	mergeCategories,
	mergeComponents,
	parseCatalogFile,
	queryComponents,
	resolveSnapshot
} from '../components';

const select: ComponentDefinition = {
	type: 'Select',
	category: 'inputs',
	label: 'Select',
	icon: '▼',
	description: 'Dropdown selection',
	container: false,
	valueType: 'string',
	defaults: { label: 'New Select', options: 'A\nB\n', value: 'A' },
	properties: [{ key: 'options', label: 'Options', editor: 'options' }]
};
const section: ComponentDefinition = {
	type: 'Section',
	category: 'layout',
	label: 'Section',
	icon: '📦',
	description: 'Grouping',
	container: true,
	valueType: 'none',
	defaults: { label: 'New Section', items: [] },
	properties: []
};
const snapshot: CatalogSnapshot = {
	categories: [{ id: 'inputs', label: 'Inputs' }, { id: 'layout', label: 'Layout' }],
	commonProperties: [{ key: 'label', label: 'Label', editor: 'text' }],
	components: [select, section]
};

suite('Component Catalog', () => {
	suite('bundled catalog', () => {
		const bundled = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../resources/components.json'), 'utf8'));

		test('is valid and every component uses a declared category', () => {
			const parsed = parseCatalogFile(bundled);
			const categoryIds = parsed.categories.map(category => category.id);
			assert.deepStrictEqual(
				{ errors: parsed.errors, unknownCategories: parsed.components.filter(c => !categoryIds.includes(c.category!)).map(c => c.type) },
				{ errors: [], unknownCategories: [] }
			);
		});

		test('keeps Select options in data, not in code', () => {
			const parsed = parseCatalogFile(bundled);
			const bundledSelect = parsed.components.find(component => component.type === 'Select');
			assert.deepStrictEqual(
				{ options: bundledSelect?.defaults?.options, editor: bundledSelect?.properties?.[0] },
				{
					options: 'Option 1\nOption 2\nOption 3\n',
					editor: { key: 'options', label: 'Options (One per Line)', editor: 'options', description: 'Choices offered by the dropdown, one per line.' }
				}
			);
		});
	});

	suite('parseCatalogFile', () => {
		test('drops malformed entries and reports them', () => {
			const parsed = parseCatalogFile({
				version: 1,
				categories: [{ id: 'a', label: 'A' }, { id: 1 }],
				commonProperties: [{ key: 'label', label: 'Label', editor: 'text' }, { key: 'x', label: 'X', editor: 'bogus' }],
				components: [
					{ type: 'Ok', label: 'Ok', valueType: 'string' },
					{ label: 'No type' },
					{ type: 'BadValue', valueType: 'date' },
					{ type: 'BadDefaults', defaults: [] },
					{ type: 'BadFlag', container: 'yes' }
				]
			});
			assert.deepStrictEqual(parsed, {
				categories: [{ id: 'a', label: 'A' }],
				commonProperties: [{ key: 'label', label: 'Label', editor: 'text' }],
				components: [
					{ type: 'Ok', label: 'Ok', valueType: 'string' },
					{ type: 'BadValue' },
					{ type: 'BadDefaults' },
					{ type: 'BadFlag' }
				],
				errors: [
					'invalid category {"id":1}',
					'commonProperties: invalid property {"key":"x","label":"X","editor":"bogus"}',
					'components[1]: "type" is required',
					'components[2] (BadValue): "valueType" must be one of string, number, boolean, array, none',
					'components[3] (BadDefaults): "defaults" must be an object',
					'components[4] (BadFlag): "container" must be a boolean'
				]
			});
		});

		test('rejects non-object input', () => {
			assert.deepStrictEqual(
				[null, [], 'x'].map(raw => parseCatalogFile(raw).errors),
				[['catalog must be a JSON object'], ['catalog must be a JSON object'], ['catalog must be a JSON object']]
			);
		});
	});

	suite('mergeComponents', () => {
		test('overrides named fields, merges defaults and replaces properties', () => {
			const merged = mergeComponents([select, section], [
				{ type: 'Select', defaults: { options: 'X\nY\n' }, properties: [] }
			]);
			assert.deepStrictEqual(merged[0], {
				...select,
				defaults: { label: 'New Select', options: 'X\nY\n', value: 'A' },
				properties: []
			});
		});

		test('adds a new component, ignores an incomplete one and removes a disabled one', () => {
			const merged = mergeComponents([select, section], [
				{ type: 'Rating', category: 'inputs', label: 'Rating' },
				{ type: 'Incomplete' },
				{ type: 'Section', disabled: true }
			]);
			assert.deepStrictEqual(merged.map(component => component.type), ['Select', 'Rating']);
			assert.deepStrictEqual(merged[1], {
				type: 'Rating',
				category: 'inputs',
				label: 'Rating',
				icon: '▫',
				description: '',
				container: false,
				valueType: 'string',
				defaults: { label: 'Rating' },
				properties: []
			});
		});
	});

	suite('mergeCategories', () => {
		test('replaces by id and appends new ids', () => {
			assert.deepStrictEqual(
				mergeCategories([{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], [{ id: 'b', label: 'Bee' }, { id: 'c', label: 'C' }]),
				[{ id: 'a', label: 'A' }, { id: 'b', label: 'Bee' }, { id: 'c', label: 'C' }]
			);
		});
	});

	suite('resolveSnapshot', () => {
		const bundled = { categories: snapshot.categories, commonProperties: snapshot.commonProperties, components: [select, section] };

		test('is empty without a bundled file and applies registrations to nothing', () => {
			assert.deepStrictEqual(resolveSnapshot(undefined, [[{ type: 'Select', label: 'X' }]]), { categories: [], commonProperties: [], components: [] });
		});

		test('returns the bundled catalog when there are no registrations', () => {
			assert.deepStrictEqual(resolveSnapshot(bundled, []), snapshot);
		});

		test('applies registrations in order, later ones winning, and honours disabled', () => {
			const resolved = resolveSnapshot(bundled, [
				[{ type: 'Select', label: 'First' }, { type: 'Rating', category: 'inputs', label: 'Rating' }],
				[{ type: 'Select', label: 'Second' }, { type: 'Section', disabled: true }]
			]);
			assert.deepStrictEqual(resolved.components.map(c => [c.type, c.label]), [['Select', 'Second'], ['Rating', 'Rating']]);
		});
	});

	suite('describeComponent / queryComponents', () => {
		test('returns growing detail levels', () => {
			assert.deepStrictEqual(
				[describeComponent(select, 'summary'), describeComponent(select, 'standard'), describeComponent(select, 'full')],
				[
					{ type: 'Select', category: 'inputs', label: 'Select', description: 'Dropdown selection' },
					{
						type: 'Select', category: 'inputs', label: 'Select', description: 'Dropdown selection',
						container: false, valueType: 'string', properties: select.properties
					},
					{
						type: 'Select', category: 'inputs', label: 'Select', description: 'Dropdown selection',
						container: false, valueType: 'string', properties: select.properties,
						icon: '▼', defaults: select.defaults
					}
				]
			);
		});

		test('returns copies that do not alias the catalog', () => {
			const info = describeComponent(select, 'full');
			info.defaults!.label = 'Changed';
			info.properties![0].label = 'Changed';
			assert.deepStrictEqual([select.defaults.label, select.properties[0].label], ['New Select', 'Options']);
		});

		test('filters by category and types, defaulting to standard detail', () => {
			assert.deepStrictEqual(
				[
					queryComponents(snapshot, { category: 'layout', detail: 'summary' }).map(c => c.type),
					queryComponents(snapshot, { types: ['Select', 'Nope'] }).map(c => c.type),
					Object.keys(queryComponents(snapshot)[0])
				],
				[['Section'], ['Select'], ['type', 'category', 'label', 'description', 'container', 'valueType', 'properties']]
			);
		});
	});

	suite('getEditableProperties', () => {
		test('lists common properties first, then type-specific ones', () => {
			assert.deepStrictEqual(
				[getEditableProperties(snapshot, 'Select').map(p => p.key), getEditableProperties(snapshot, 'Form').map(p => p.key)],
				[['label', 'options'], ['label']]
			);
		});
	});

	suite('createNodeFromDefinition', () => {
		let counter = 0;
		const nextUuid = () => `child-${++counter}`;

		test('builds a node from defaults', () => {
			assert.deepStrictEqual(
				createNodeFromDefinition(select, 'n-1', nextUuid, '2026-01-01'),
				{ type: 'Select', uuid: 'n-1', label: 'New Select', options: 'A\nB\n', value: 'A' }
			);
		});

		test('resolves $today and assigns uuids to child nodes without copying the defaults', () => {
			counter = 0;
			const table: ComponentDefinition = {
				...section,
				type: 'Table',
				defaults: { label: 'T', value: '$today', items: [{ type: 'TextInput', label: 'Column 1', items: [{ type: 'TextInput' }] }], data: [] }
			};
			const node = createNodeFromDefinition(table, 't-1', nextUuid, '2026-01-01');
			assert.deepStrictEqual(
				{ node, defaultsUntouched: (table.defaults.items as object[])[0] },
				{
					node: {
						type: 'Table', uuid: 't-1', label: 'T', value: '2026-01-01', data: [],
						items: [{ type: 'TextInput', label: 'Column 1', uuid: 'child-1', items: [{ type: 'TextInput', uuid: 'child-2' }] }]
					},
					defaultsUntouched: { type: 'TextInput', label: 'Column 1', items: [{ type: 'TextInput' }] }
				}
			);
		});
	});
});
