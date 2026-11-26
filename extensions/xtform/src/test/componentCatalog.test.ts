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
	getEditableProperties,
	listApiDefinitions,
	mergeCategories,
	mergeComponents,
	parseCatalogFile,
	resolveSnapshot,
	toApiDefinition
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
		const bundled = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../src/components/components.json'), 'utf8'));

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

	suite('toApiDefinition / listApiDefinitions', () => {
		const bundled = parseCatalogFile(JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../src/components/components.json'), 'utf8')));
		const bundledApi = listApiDefinitions(resolveSnapshot(bundled, []));
		const byName = (name: string) => bundledApi.find(component => component.name === name);

		test('derives agent fields from a definition without agent metadata', () => {
			assert.deepStrictEqual(
				[toApiDefinition(select), toApiDefinition(section)],
				[
					{ name: 'Select', category: 'inputs', group: 'scalar', value: 'string', container: false, columns: false, needsOptions: true, description: ['Dropdown selection'] },
					{ name: 'Section', category: 'layout', group: 'layout', value: null, container: true, columns: false, needsOptions: false, description: ['Grouping'] }
				]
			);
		});

		test('prefers explicit agent metadata and returns copies', () => {
			const withAgent: ComponentDefinition = { ...select, agent: { group: 'scalar', base: 'enum', description: ['A', 'B'] } };
			const api = toApiDefinition(withAgent);
			api.description.push('changed');
			assert.deepStrictEqual(
				{ api, source: withAgent.agent!.description },
				{
					api: { name: 'Select', category: 'inputs', group: 'scalar', base: 'enum', value: 'string', container: false, columns: false, needsOptions: true, description: ['A', 'B', 'changed'] },
					source: ['A', 'B']
				}
			);
		});

		test('bundled catalog matches the agent contract', () => {
			assert.deepStrictEqual(
				{
					errors: bundled.errors,
					containers: bundledApi.filter(c => c.container).map(c => c.name),
					columns: bundledApi.filter(c => c.columns).map(c => c.name),
					needsOptions: bundledApi.filter(c => c.needsOptions).map(c => c.name),
					groups: bundledApi.map(c => `${c.name}:${c.category}:${c.group}`),
					values: ['IntegerInput', 'DecimalInput', 'DatePicker', 'TimePicker', 'Table'].map(name => byName(name)?.value)
				},
				{
					errors: [],
					containers: ['Section', 'CollapsibleSection', 'Tab'],
					columns: ['Table'],
					needsOptions: ['Select', 'RadioGroup'],
					groups: [
						'TextInput:inputs:scalar', 'TextArea:inputs:scalar', 'IntegerInput:inputs:scalar', 'DecimalInput:inputs:scalar',
						'Checkbox:inputs:scalar', 'DatePicker:inputs:scalar', 'TimePicker:inputs:scalar', 'Select:inputs:scalar',
						'RadioGroup:inputs:scalar', 'Section:layout:layout', 'CollapsibleSection:layout:layout', 'Tab:layout:layout',
						'FormLink:advanced:scalar', 'Table:advanced:structured'
					],
					values: ['integer', 'number', 'date', 'time', null]
				}
			);
		});

		test('rejects malformed agent metadata and keeps the rest', () => {
			const parsed = parseCatalogFile({
				version: 1,
				components: [{ type: 'A', agent: { group: 'bogus', value: 'float', base: 1, columns: 'no', description: 'x' } }, { type: 'B', agent: [] }]
			});
			assert.deepStrictEqual(parsed, {
				categories: [],
				commonProperties: [],
				components: [{ type: 'A', agent: {} }, { type: 'B' }],
				errors: [
					'components[0] (A): "agent.group" must be one of scalar, structured, layout',
					'components[0] (A): "agent.value" must be null or one of string, integer, number, boolean, date, time',
					'components[0] (A): "agent.base" must be a string',
					'components[0] (A): "agent.columns" must be a boolean',
					'components[0] (A): "agent.description" must be an array of strings',
					'components[1] (B): "agent" must be an object'
				]
			});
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
