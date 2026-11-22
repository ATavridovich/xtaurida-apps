/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import {
	parseXtformDocument,
	serializeXtformDocument,
	updateNodeProperty,
	updateNodeValue
} from '../parsers/yamlParser';
import { XtformParseError } from '../parsers/xtformDocument';

suite('YAML Parser (spec/xtform-format.md)', () => {
	const validDocument = `type: Form
uuid: "form-001"
label: "Test Form"
description: "A test form"
instructions.on_change: "Recalculate totals"
items:
  - type: Section
    uuid: "s-001"
    label: "Test Section"
    items:
      - type: TextInput
        uuid: "f-001"
        label: "Test Field"
        value: "Test Value"
      - type: IntegerInput
        uuid: "f-002"
        value: 42
`;

	suite('parseXtformDocument', () => {
		test('parses the hierarchy and unflattens dotted instruction keys', () => {
			const doc = parseXtformDocument(validDocument);

			assert.deepStrictEqual(
				{
					uuid: doc.uuid,
					label: doc.label,
					instructions: doc.instructions,
					sectionItems: doc.items?.[0].items?.map(item => [item.uuid, item.value])
				},
				{
					uuid: 'form-001',
					label: 'Test Form',
					instructions: { on_change: 'Recalculate totals' },
					sectionItems: [['f-001', 'Test Value'], ['f-002', 42]]
				}
			);
		});

		test('rejects invalid documents with XtformParseError', () => {
			const invalid = [
				'just a string',
				'type: Section\nuuid: x',
				'type: Form\nlabel: no uuid',
				'type: Form\nuuid: [unmatched'
			];

			assert.deepStrictEqual(
				invalid.map(content => {
					try {
						parseXtformDocument(content);
						return 'no error';
					} catch (error) {
						return error instanceof XtformParseError ? 'XtformParseError' : String(error);
					}
				}),
				invalid.map(() => 'XtformParseError')
			);
		});
	});

	suite('serializeXtformDocument', () => {
		test('round-trips and writes dotted keys back to disk format', () => {
			const doc = parseXtformDocument(validDocument);
			const serialized = serializeXtformDocument(doc);

			assert.deepStrictEqual(
				{ dotted: /instructions\.on_change"?:/.test(serialized), reparsed: parseXtformDocument(serialized) },
				{ dotted: true, reparsed: doc }
			);
		});

		test('writes multi-line options as a literal block', () => {
			const doc = parseXtformDocument(`type: Form
uuid: "form-001"
items:
  - type: Select
    uuid: "f-001"
    options: "A\\nB\\n"
`);

			assert.match(serializeXtformDocument(doc), /"?options"?: \|/);
		});
	});

	suite('updateNodeValue', () => {
		test('updates a nested value, bumps revision and leaves the original untouched', () => {
			const doc = parseXtformDocument(validDocument);
			const updated = updateNodeValue(doc, 'f-001', 'Updated Value');

			assert.deepStrictEqual(
				{
					updated: updated.items?.[0].items?.map(item => item.value),
					revision: updated.revision,
					original: doc.items?.[0].items?.[0].value,
					uuidPreserved: updated.uuid
				},
				{ updated: ['Updated Value', 42], revision: 1, original: 'Test Value', uuidPreserved: 'form-001' }
			);
		});

		test('ignores an unknown uuid but still bumps revision', () => {
			const doc = parseXtformDocument(validDocument);
			const updated = updateNodeValue(doc, 'missing', 'x');

			assert.deepStrictEqual(
				{ items: updated.items, revision: updated.revision },
				{ items: doc.items, revision: 1 }
			);
		});
	});

	suite('updateNodeProperty', () => {
		test('sets plain and dotted instruction properties', () => {
			const doc = parseXtformDocument(validDocument);
			const updated = updateNodeProperty(updateNodeProperty(doc, 'f-001', 'label', 'Renamed'), 'f-001', 'instructions.on_change', 'Check');
			const field = updated.items?.[0].items?.[0];

			assert.deepStrictEqual(
				{ label: field?.label, instructions: field?.instructions, revision: updated.revision },
				{ label: 'Renamed', instructions: { on_change: 'Check' }, revision: 2 }
			);
		});
	});
});
